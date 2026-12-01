import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ApiError, notFound } from '@/lib/api/errors';
import { isUniqueViolation } from '@/lib/api/server';
import { writeAudit, type Tx } from '@/lib/audit';
import { scopeToCompany, type AuthContext } from '@/lib/auth/policy';
import { getDb } from '@/lib/db/client';
import {
  cashClosingCounts,
  cashClosings,
  cashExpenses,
  cashPhotos,
  cashReceiveAttempts,
  employees,
} from '@/lib/db/schema';
import {
  CANCEL_RECEIVE_MINUTES,
  cashDiff,
  countedTotal,
  DENOMINATIONS,
  envelopeFits,
  expectedTotal,
  isCleanClosing,
  MAX_RECEIVE_ATTEMPTS,
  openingCheck,
  remainingCash,
  type NoteCounts,
} from '@/lib/domain/cash';
import { vietnamToday } from '@/lib/domain/date';
import { REQUEST_EDIT_MINUTES } from '@/lib/domain/request-window';
import { addDays } from '@/lib/engine/time';
import { formatDate, formatMoney } from '@/lib/format';
import type {
  CashCloseInput,
  CashListQuery,
  CashOpeningInput,
  CashReceiveInput,
  CashReviewInput,
} from '@/lib/validation/cash';
import { actorOf } from './actor';
import {
  attachPhotos,
  discardDetached,
  photoViews,
  readPhoto,
  removePhotoFiles,
  storePhoto,
} from './cash-photos';
import { currentShift } from './inventory';
import { canKeepStock } from './inventory-stock';
import { notify } from './notifications';

type Reader = Pick<Tx, 'select'>;
type ClosingRow = typeof cashClosings.$inferSelect;

const MINUTE_MS = 60_000;

const receiver = alias(employees, 'cash_receiver');
const closer = alias(employees, 'cash_closer');
const reviewer = alias(employees, 'cash_reviewer');
const collector = alias(employees, 'cash_collector');

const closingQuery = (db: Reader) =>
  db
    .select({
      closing: cashClosings,
      receiverName: receiver.name,
      closerName: closer.name,
      reviewerName: reviewer.name,
      collectorName: collector.name,
    })
    .from(cashClosings)
    .leftJoin(receiver, eq(receiver.id, cashClosings.receiverId))
    .leftJoin(closer, eq(closer.id, cashClosings.closerId))
    .leftJoin(reviewer, eq(reviewer.id, cashClosings.reviewedBy))
    .leftJoin(collector, eq(collector.id, cashClosings.envelopeCollectedBy));

type QueryRow = Awaited<ReturnType<ReturnType<typeof closingQuery>['execute']>>[number];

/** Hạn người chốt còn sửa sổ vừa chốt: 10 phút từ lúc chốt, khi quản trị chưa xử lý. */
function editableUntil({ status, closedAt }: Pick<ClosingRow, 'status' | 'closedAt'>, now: Date) {
  if (status !== 'submitted' || !closedAt) return null;
  const until = new Date(closedAt.getTime() + REQUEST_EDIT_MINUTES * MINUTE_MS);
  return now < until ? until : null;
}

const cancelUntil = ({ receivedAt }: Pick<ClosingRow, 'receivedAt'>) =>
  new Date(receivedAt.getTime() + CANCEL_RECEIVE_MINUTES * MINUTE_MS);

/** Đối chiếu giao ca của một sổ, tính lại từ sổ ca trước mỗi lần đọc. */
function openingOf(closing: ClosingRow, previous: QueryRow | undefined) {
  // Sổ nhận trước khi có đếm mù: so với số sổ trước đã chụp lúc nhận
  if (!closing.previousClosingId || !previous) {
    const snapshot =
      closing.openingExpected === null ? null : { counted: closing.openingExpected, envelope: 0 };
    return { ...openingCheck(closing.opening, snapshot), previous: null };
  }
  return {
    ...openingCheck(closing.opening, previous.closing),
    previous: {
      date: previous.closing.date,
      shiftName: previous.closing.shiftName,
      closerName: previous.closerName,
    },
  };
}

/**
 * Sổ kèm số tờ, các khoản chi, ảnh và tên người; `remaining` là tiền để lại cho ca sau. `canSeePhotos`
 * chọn sổ nào người xem được thấy ảnh phiếu POS. Sổ khớp cả đầu ca lẫn cuối ca hết hạn sửa thì `status`
 * là `confirmed` (tự xác nhận) dù trong CSDL vẫn là `submitted`.
 */
async function withDetail(
  db: Reader,
  rows: readonly QueryRow[],
  now: Date,
  canSeePhotos: (closing: ClosingRow) => boolean = () => true,
) {
  const ids = rows.map(({ closing }) => closing.id);
  const previousIds = [...new Set(rows.flatMap(({ closing }) => closing.previousClosingId ?? []))];
  const visible = new Set(
    rows.filter(({ closing }) => canSeePhotos(closing)).map(({ closing }) => closing.id),
  );
  const [previousRows, counts, expenses, photosOf] = await Promise.all([
    previousIds.length === 0 ? [] : closingQuery(db).where(inArray(cashClosings.id, previousIds)),
    ids.length === 0
      ? []
      : db.select().from(cashClosingCounts).where(inArray(cashClosingCounts.closingId, ids)),
    ids.length === 0
      ? []
      : db
          .select()
          .from(cashExpenses)
          .where(inArray(cashExpenses.closingId, ids))
          .orderBy(asc(cashExpenses.sortOrder)),
    photoViews(db, ids, (id) => visible.has(id)),
  ]);
  return rows.map(({ closing, receiverName, closerName, reviewerName, collectorName }) => {
    const opening = openingOf(
      closing,
      previousRows.find((row) => row.closing.id === closing.previousClosingId),
    );
    const until = editableUntil(closing, now);
    const autoConfirmed =
      closing.status === 'submitted' && !until && isCleanClosing(closing.diff, opening.check);
    return {
      ...closing,
      status: autoConfirmed ? ('confirmed' as const) : closing.status,
      /** Sổ khớp, hết hạn sửa nên tự xác nhận, không cần Quản trị viên bấm. */
      autoConfirmed,
      receiverName,
      closerName,
      reviewerName,
      collectorName,
      receivedAt: closing.receivedAt.toISOString(),
      closedAt: closing.closedAt?.toISOString() ?? null,
      reviewedAt: closing.reviewedAt?.toISOString() ?? null,
      envelopeCollectedAt: closing.envelopeCollectedAt?.toISOString() ?? null,
      createdAt: closing.createdAt.toISOString(),
      remaining: closing.counted === null ? null : remainingCash(closing.counted, closing.envelope),
      /** Tiền ca trước để lại, tính lại từ sổ ca trước; null khi không có sổ trước hoặc ca trước chưa chốt. */
      openingExpected: opening.expected,
      /** Lệch giao ca: đầu ca đếm được trừ tiền ca trước để lại. */
      openingDiff: opening.diff,
      openingCheck: opening.check,
      previous: opening.previous,
      editableUntil: until?.toISOString() ?? null,
      /** Người chốt còn sửa được: trong 10 phút đầu, hoặc quản trị yêu cầu sửa. */
      canEdit: closing.status === 'returned' || until !== null,
      /** Còn huỷ nhận két được: chưa chốt và trong 10 phút từ lúc nhận. Chỉ người nhận được huỷ. */
      canCancel: closing.status === 'received' && now < cancelUntil(closing),
      counts: Object.fromEntries(
        counts
          .filter((row) => row.closingId === closing.id)
          .map(({ denomination, notes }) => [denomination, notes]),
      ) as NoteCounts,
      expenses: expenses
        .filter((row) => row.closingId === closing.id)
        .map(({ id, amount, reason }) => ({ id, amount, reason })),
      ...photosOf(closing.id),
    };
  });
}

export type CashClosingView = Awaited<ReturnType<typeof withDetail>>[number];

/**
 * Sổ ca trước để đối chiếu khi nhận két: sổ nhận két gần nhất của quán. Sổ đó chưa chốt thì chưa so
 * được, khi ca trước chốt muộn lệch mới hiện.
 */
async function latestBook(db: Reader, companyId: string) {
  const [row] = await closingQuery(db)
    .where(eq(cashClosings.companyId, companyId))
    .orderBy(desc(cashClosings.receivedAt))
    .limit(1);
  return row ?? null;
}

/** Các lần nhận két đếm lệch của mình trong ca này, cũ trước. */
const attemptsOf = (db: Reader, ctx: AuthContext, shift: Shift) =>
  db
    .select({ amount: cashReceiveAttempts.amount })
    .from(cashReceiveAttempts)
    .where(
      and(
        eq(cashReceiveAttempts.employeeId, ctx.employee.id),
        eq(cashReceiveAttempts.date, shift.date),
        sql`${cashReceiveAttempts.shiftId} is not distinct from ${shift.shiftId}`,
      ),
    )
    .orderBy(asc(cashReceiveAttempts.createdAt));

/** Quản trị viên đang làm của quán: nhận báo lệch giao ca. */
const activeAdmins = (db: Reader, companyId: string) =>
  db
    .select({ id: employees.id })
    .from(employees)
    .where(
      and(eq(employees.companyId, companyId), eq(employees.role, 'admin'), eq(employees.status, 'active')),
    );

const shortfall = (diff: number) => (diff < 0 ? `thiếu ${formatMoney(-diff)}` : `dư ${formatMoney(diff)}`);
const bookLabel = ({ shiftName, date }: Pick<ClosingRow, 'shiftName' | 'date'>) =>
  `${shiftName} ${formatDate(date).slice(0, 5)}`;

/** Báo Quản trị viên (và người chốt ca trước nếu có) khi đầu ca của `book` lệch tiền ca trước để lại. */
async function notifyHandoverGap(
  tx: Tx,
  companyId: string,
  book: ClosingRow,
  previous: ClosingRow,
  diff: number,
  extra: readonly (string | null)[] = [],
) {
  const admins = await activeAdmins(tx, companyId);
  const people = [...new Set([...admins.map(({ id }) => id), ...extra.flatMap((id) => id ?? [])])];
  await notify(
    tx,
    people.map((employeeId) => ({
      companyId,
      employeeId,
      kind: 'cash' as const,
      title: 'Lệch giao ca',
      body: `${bookLabel(book)} nhận két ${shortfall(diff)} so với sổ ${bookLabel(previous)}`,
      href: '/app/so-chot-ca',
    })),
  );
}

/** Sổ của ca đang làm, theo ngày và ca của lần VÀO CA. */
const sameShift = (companyId: string, date: string, shiftId: string | null) =>
  and(
    eq(cashClosings.companyId, companyId),
    eq(cashClosings.date, date),
    sql`${cashClosings.shiftId} is not distinct from ${shiftId}`,
  );

type Shift = NonNullable<Awaited<ReturnType<typeof currentShift>>>;

/** Pha chế đang trong ca; không thì báo lý do. */
async function cashShift(db: Reader, ctx: AuthContext, now: Date): Promise<Shift> {
  const shift = await currentShift(db, ctx, now);
  if (!shift) throw new ApiError(409, 'Bạn cần VÀO CA trước khi nhận hay chốt két');
  if (!(await canKeepStock(db, ctx))) throw new ApiError(403, 'Chỉ nhân viên Pha chế được nhận, chốt két');
  return shift;
}

// ——— App nhân viên ———

/**
 * Thẻ Két tiền ở màn Chấm công: sổ của ca này; chưa nhận két thì ca trước là ca nào (không kèm số tiền,
 * nhận két là đếm mù), còn mấy lượt đếm, và số lệch khi đã đếm lệch đủ lượt.
 */
export async function getMyCash(ctx: AuthContext, now: Date = new Date()) {
  const db = getDb();
  const shift = await currentShift(db, ctx, now);
  const canUse = await canKeepStock(db, ctx);
  if (!shift || !canUse) return { shift: null, canUse, closing: null, previous: null, receive: null };
  const shiftView = { date: shift.date, shiftName: shift.shiftName };

  const [current] = await closingQuery(db).where(sameShift(ctx.company.id, shift.date, shift.shiftId));
  if (current) {
    const [closing] = await withDetail(db, [current], now);
    const canCancel = closing!.canCancel && closing!.receiverId === ctx.employee.id;
    return { shift: shiftView, canUse, closing: { ...closing!, canCancel }, previous: null, receive: null };
  }

  const [before, attempts] = await Promise.all([latestBook(db, ctx.company.id), attemptsOf(db, ctx, shift)]);
  const last = attempts.at(-1);
  const gap =
    before && last && attempts.length >= MAX_RECEIVE_ATTEMPTS
      ? openingCheck(last.amount, before.closing).diff
      : null;
  return {
    shift: shiftView,
    canUse,
    closing: null,
    previous: before
      ? {
          date: before.closing.date,
          shiftName: before.closing.shiftName,
          closerName: before.closerName,
          closed: before.closing.closedAt !== null,
        }
      : null,
    receive: {
      attemptsLeft: Math.max(0, MAX_RECEIVE_ATTEMPTS - attempts.length),
      /** Đã đếm lệch đủ lượt: số đếm lần cuối và lệch bao nhiêu, nhận két với số này kèm lý do. */
      mismatch: gap ? { counted: last!.amount, diff: gap } : null,
    },
  };
}

export type MyCashView = Awaited<ReturnType<typeof getMyCash>>;

export type ReceiveOutcome =
  | { outcome: 'received'; closing: ClosingRow }
  | { outcome: 'recount'; attemptsLeft: number }
  | { outcome: 'mismatch'; counted: number; diff: number };

/**
 * Nhận két đầu ca, đếm mù: so tổng đếm được với tiền ca trước để lại. Khớp, không có sổ trước hoặc ca
 * trước chưa chốt thì nhận luôn. Lệch thì ghi một lượt và bảo đếm lại; lệch đủ lượt thì cho biết lệch bao
 * nhiêu, chỉ nhận được với số đếm lần cuối kèm lý do, rồi báo Quản trị viên và người chốt ca trước.
 */
export async function receiveCash(
  ctx: AuthContext,
  input: CashReceiveInput,
  now: Date = new Date(),
): Promise<ReceiveOutcome> {
  try {
    return await getDb().transaction(async (tx): Promise<ReceiveOutcome> => {
      const shift = await cashShift(tx, ctx, now);
      const [existing] = await tx
        .select({ id: cashClosings.id })
        .from(cashClosings)
        .where(sameShift(ctx.company.id, shift.date, shift.shiftId));
      if (existing) throw new ApiError(409, 'Ca này đã có người nhận két');

      const before = await latestBook(tx, ctx.company.id);
      const previous = before?.closing ?? null;
      const attempts = await attemptsOf(tx, ctx, shift);
      const last = attempts.at(-1);
      const lastGap =
        last && attempts.length >= MAX_RECEIVE_ATTEMPTS ? openingCheck(last.amount, previous).diff : null;

      let opening: number;
      if (input.acceptMismatch) {
        if (!last || attempts.length < MAX_RECEIVE_ATTEMPTS) {
          throw new ApiError(409, 'Đếm két rồi nhập tổng số tiền');
        }
        opening = last.amount;
      } else if (lastGap) {
        // Đã biết lệch bao nhiêu thì không cho nhập số khác nữa
        return { outcome: 'mismatch', counted: last!.amount, diff: lastGap };
      } else {
        opening = input.opening!;
        const { check, diff } = openingCheck(opening, previous);
        if (check === 'mismatch') {
          await tx.insert(cashReceiveAttempts).values({
            companyId: ctx.company.id,
            employeeId: ctx.employee.id,
            date: shift.date,
            shiftId: shift.shiftId,
            amount: opening,
          });
          await writeAudit(tx, actorOf(ctx), {
            action: 'cash_closing.receive_mismatch',
            entity: 'cash_closing',
            entityId: previous!.id,
            after: {
              date: shift.date,
              shiftId: shift.shiftId,
              amount: opening,
              attempt: attempts.length + 1,
            },
          });
          const attemptsLeft = MAX_RECEIVE_ATTEMPTS - attempts.length - 1;
          return attemptsLeft > 0
            ? { outcome: 'recount', attemptsLeft }
            : { outcome: 'mismatch', counted: opening, diff: diff! };
        }
      }

      const { diff } = openingCheck(opening, previous);
      const [closing] = await tx
        .insert(cashClosings)
        .values({
          companyId: ctx.company.id,
          date: shift.date,
          shiftId: shift.shiftId,
          shiftName: shift.shiftName ?? 'Ca ngoài lịch',
          receiverId: ctx.employee.id,
          receivedAt: now,
          previousClosingId: previous?.id ?? null,
          openingExpected:
            previous?.counted == null ? null : remainingCash(previous.counted, previous.envelope),
          opening,
          openingNote: diff ? input.openingNote : null,
        })
        .returning();
      if (diff && previous) {
        await notifyHandoverGap(tx, ctx.company.id, closing!, previous, diff, [
          previous.closerId === ctx.employee.id ? null : previous.closerId,
        ]);
      }
      await writeAudit(tx, actorOf(ctx), {
        action: 'cash_closing.receive',
        entity: 'cash_closing',
        entityId: closing!.id,
        after: closing,
      });
      return { outcome: 'received', closing: closing! };
    });
  } catch (error) {
    // Hai pha chế cùng bấm nhận: chỉ một sổ cho mỗi ca
    if (isUniqueViolation(error)) throw new ApiError(409, 'Ca này đã có người nhận két');
    throw error;
  }
}

/** Người nhận két huỷ nhận (nhầm người, nhầm ca) khi chưa chốt và trong 10 phút; ảnh đã gửi xoá theo. */
export async function cancelReceive(ctx: AuthContext, now: Date = new Date()) {
  const paths = await getDb().transaction(async (tx) => {
    const shift = await cashShift(tx, ctx, now);
    const [closing] = await tx
      .select()
      .from(cashClosings)
      .where(sameShift(ctx.company.id, shift.date, shift.shiftId))
      .for('update');
    if (!closing) throw new ApiError(409, 'Ca này chưa nhận két');
    if (closing.receiverId !== ctx.employee.id) {
      throw new ApiError(403, 'Chỉ người nhận két huỷ được');
    }
    if (closing.status !== 'received') throw new ApiError(409, 'Đã chốt két, không huỷ được');
    if (now >= cancelUntil(closing)) {
      throw new ApiError(409, `Đã quá ${CANCEL_RECEIVE_MINUTES} phút từ lúc nhận két, báo Quản trị viên`);
    }
    const photos = await tx
      .select({ path: cashPhotos.path })
      .from(cashPhotos)
      .where(eq(cashPhotos.closingId, closing.id));
    await tx.delete(cashClosings).where(eq(cashClosings.id, closing.id));
    await writeAudit(tx, actorOf(ctx), {
      action: 'cash_closing.cancel',
      entity: 'cash_closing',
      entityId: closing.id,
      before: closing,
    });
    return photos.map(({ path }) => path);
  });
  await removePhotoFiles(paths);
}

/**
 * Ca sau đã nhận két theo sổ này trước khi sổ chốt (chốt muộn) hoặc sổ đổi số để lại sau khi giao: số
 * để lại không khớp đầu ca ca sau thì báo Quản trị viên. Lệch tự hiện ở sổ ca sau vì tính lại khi đọc.
 */
async function warnSuccessors(tx: Tx, before: ClosingRow, after: ClosingRow) {
  const left = remainingCash(after.counted!, after.envelope);
  if (before.counted !== null && remainingCash(before.counted, before.envelope) === left) return;
  const next = await tx.select().from(cashClosings).where(eq(cashClosings.previousClosingId, after.id));
  for (const book of next.filter(({ opening }) => opening !== left)) {
    await notifyHandoverGap(tx, after.companyId, book, after, cashDiff(book.opening, left));
  }
}

/** Ghi số chốt ca vào sổ: tự tính tổng, tổng thực, lệch; lệch khác 0 phải có ghi chú. */
async function writeClose(tx: Tx, ctx: AuthContext, closing: ClosingRow, input: CashCloseInput, now: Date) {
  const counts: NoteCounts = Object.fromEntries(
    DENOMINATIONS.map((value) => [value, input.counts[String(value)] ?? 0]),
  );
  const counted = countedTotal(counts);
  const expenseTotal = input.expenses.reduce((total, { amount }) => total + amount, 0);
  const expected = expectedTotal({
    opening: closing.opening,
    cashRevenue: input.cashRevenue,
    expenses: input.expenses,
  });
  const diff = cashDiff(counted, expected);
  if (!envelopeFits(counted, input.envelope)) {
    throw new ApiError(400, 'Phong bì vượt tiền đếm được', {
      envelope: `Tối đa ${formatMoney(counted)}`,
    });
  }
  if (diff !== 0 && !input.note) {
    throw new ApiError(400, 'Két lệch, ghi lý do', { note: 'Ghi lý do lệch' });
  }

  const [after] = await tx
    .update(cashClosings)
    .set({
      closerId: ctx.employee.id,
      closedAt: now,
      cashRevenue: input.cashRevenue,
      transferRevenue: input.transferRevenue,
      expenseTotal,
      expected,
      counted,
      diff,
      envelope: input.envelope,
      note: input.note,
      photoCount: input.photoIds.length,
      status: 'submitted',
    })
    .where(eq(cashClosings.id, closing.id))
    .returning();
  await warnSuccessors(tx, closing, after!);
  await attachPhotos(tx, closing.id, input.photoIds, now);
  await tx.delete(cashClosingCounts).where(eq(cashClosingCounts.closingId, closing.id));
  await tx.delete(cashExpenses).where(eq(cashExpenses.closingId, closing.id));
  const noted = DENOMINATIONS.filter((value) => (counts[value] ?? 0) > 0);
  if (noted.length > 0) {
    await tx
      .insert(cashClosingCounts)
      .values(
        noted.map((denomination) => ({ closingId: closing.id, denomination, notes: counts[denomination]! })),
      );
  }
  if (input.expenses.length > 0) {
    await tx.insert(cashExpenses).values(
      input.expenses.map(({ amount, reason }, sortOrder) => ({
        closingId: closing.id,
        amount,
        reason,
        sortOrder,
      })),
    );
  }
  await writeAudit(tx, actorOf(ctx), {
    action: closing.closedAt ? 'cash_closing.update' : 'cash_closing.close',
    entity: 'cash_closing',
    entityId: closing.id,
    before: closing,
    after: { ...after, counts, expenses: input.expenses, photoIds: input.photoIds },
  });
  return after!;
}

/** Sổ đã chốt chỉ sửa được trong 10 phút khi chờ xử lý, hoặc khi quản trị yêu cầu sửa. */
function assertEditable(closing: ClosingRow, now: Date) {
  if (closing.status === 'confirmed') throw new ApiError(409, 'Sổ đã được xác nhận, không sửa được nữa');
  if (closing.status === 'submitted' && !editableUntil(closing, now)) {
    throw new ApiError(409, `Đã quá ${REQUEST_EDIT_MINUTES} phút từ lúc chốt, không sửa được nữa`);
  }
}

/** Sổ của ca đang làm, khoá để ghi; pha chế nào trong ca cũng chốt được, một người chốt cho cả ca. */
async function currentClosing(tx: Tx, ctx: AuthContext, now: Date) {
  const shift = await cashShift(tx, ctx, now);
  const [closing] = await tx
    .select()
    .from(cashClosings)
    .where(sameShift(ctx.company.id, shift.date, shift.shiftId))
    .for('update');
  if (!closing) throw new ApiError(409, 'Nhận két đầu ca trước khi chốt');
  assertEditable(closing, now);
  return closing;
}

/** Sổ mình đã chốt, khoá để sửa: khi quản trị yêu cầu sửa (kể cả đã hết ca), hoặc trong 10 phút đầu. */
async function myClosing(tx: Tx, ctx: AuthContext, id: string, now: Date) {
  const [closing] = await tx
    .select()
    .from(cashClosings)
    .where(and(eq(cashClosings.id, id), eq(cashClosings.closerId, ctx.employee.id)))
    .for('update');
  if (!closing) throw notFound('sổ chốt ca');
  assertEditable(closing, now);
  return closing;
}

/** Chốt két của ca đang làm; gửi lại trong 10 phút là sửa. */
export async function closeCash(ctx: AuthContext, input: CashCloseInput, now: Date = new Date()) {
  const after = await getDb().transaction(async (tx) =>
    writeClose(tx, ctx, await currentClosing(tx, ctx, now), input, now),
  );
  await discardDetached(after.id, now);
  return after;
}

/** Người chốt sửa sổ của mình. */
export async function updateMyCash(
  ctx: AuthContext,
  id: string,
  input: CashCloseInput,
  now: Date = new Date(),
) {
  const after = await getDb().transaction(async (tx) =>
    writeClose(tx, ctx, await myClosing(tx, ctx, id, now), input, now),
  );
  await discardDetached(after.id, now);
  return after;
}

/**
 * Gửi một ảnh phiếu POS trước khi chốt: không có `closingId` là sổ của ca đang làm, có là sổ mình chốt
 * đang sửa. Ảnh chỉ thuộc sổ khi lần chốt hoặc sửa sau đó chọn nó.
 */
export async function uploadCashPhoto(
  ctx: AuthContext,
  closingId: string | null,
  file: FormDataEntryValue | null,
  now: Date = new Date(),
) {
  const photo = await readPhoto(file);
  return getDb().transaction(async (tx) => {
    const closing = closingId ? await myClosing(tx, ctx, closingId, now) : await currentClosing(tx, ctx, now);
    return storePhoto(tx, ctx, closing, photo);
  });
}

/** [Đề xuất] Số sổ gần nhất hiện ở tab Tôi. */
const MY_LIMIT = 20;

/** Sổ mình nhận két hoặc chốt két, mới nhất trước. */
export async function listMyCash(ctx: AuthContext, now: Date = new Date()) {
  const db = getDb();
  const me = ctx.employee.id;
  const rows = await closingQuery(db)
    .where(
      and(
        eq(cashClosings.companyId, ctx.company.id),
        or(eq(cashClosings.receiverId, me), eq(cashClosings.closerId, me)),
      ),
    )
    .orderBy(desc(cashClosings.date), desc(cashClosings.receivedAt))
    .limit(MY_LIMIT);
  // Chỉ người chốt sửa được sổ; người nhận két chỉ xem
  const closings = await withDetail(db, rows, now, (closing) => closing.closerId === me);
  return closings.map((row) => ({ ...row, isCloser: row.closerId === me }));
}

// ——— Quản trị viên ———

/** [Đề xuất] Trang Sổ chốt ca mặc định xem chừng này ngày gần nhất. */
const DEFAULT_DAYS = 31;
/** [Đề xuất] Phong bì đã thu hiện chừng này dòng gần nhất. */
const COLLECTED_LIMIT = 50;

export async function listCashClosings(ctx: AuthContext, query: CashListQuery, now: Date = new Date()) {
  const db = getDb();
  const today = vietnamToday(now);
  const to = query.to ?? today;
  const from = query.from ?? addDays(to, -(DEFAULT_DAYS - 1));
  const company = scopeToCompany(ctx, cashClosings.companyId);
  const [rows, waiting, collected] = await Promise.all([
    closingQuery(db)
      .where(and(company, gte(cashClosings.date, from), lte(cashClosings.date, to)))
      .orderBy(desc(cashClosings.date), desc(cashClosings.receivedAt)),
    closingQuery(db)
      .where(and(company, sql`${cashClosings.envelope} > 0`, isNull(cashClosings.envelopeCollectedAt)))
      .orderBy(desc(cashClosings.closedAt)),
    closingQuery(db)
      .where(and(company, isNotNull(cashClosings.envelopeCollectedAt)))
      .orderBy(desc(cashClosings.envelopeCollectedAt))
      .limit(COLLECTED_LIMIT),
  ]);
  const envelope = (row: QueryRow) => ({
    id: row.closing.id,
    date: row.closing.date,
    shiftName: row.closing.shiftName,
    closerName: row.closerName,
    amount: row.closing.envelope,
    collectorName: row.collectorName,
    collectedAt: row.closing.envelopeCollectedAt?.toISOString() ?? null,
  });
  return {
    from,
    to,
    closings: await withDetail(db, rows, now),
    envelopes: { waiting: waiting.map(envelope), collected: collected.map(envelope) },
  };
}

export type CashListView = Awaited<ReturnType<typeof listCashClosings>>;

async function lockClosing(tx: Tx, ctx: AuthContext, id: string) {
  const [closing] = await tx
    .select()
    .from(cashClosings)
    .where(and(eq(cashClosings.id, id), scopeToCompany(ctx, cashClosings.companyId)))
    .for('update');
  if (!closing) throw notFound('sổ chốt ca');
  return closing;
}

/**
 * Xác nhận thì khoá sổ; yêu cầu sửa thì người chốt sửa rồi gửi lại. Người chốt nhận thông báo. Sổ khớp
 * đã tự xác nhận thì không cần xử lý.
 */
export async function reviewCash(
  ctx: AuthContext,
  id: string,
  { decision, note }: CashReviewInput,
  now: Date = new Date(),
) {
  await getDb().transaction(async (tx) => {
    const closing = await lockClosing(tx, ctx, id);
    const [view] = await withDetail(tx, await closingQuery(tx).where(eq(cashClosings.id, id)), now);
    if (view!.autoConfirmed) throw new ApiError(409, 'Sổ khớp, đã tự xác nhận');
    if (closing.status !== 'submitted') throw new ApiError(409, 'Sổ này chưa chốt hoặc đã được xử lý');
    const [after] = await tx
      .update(cashClosings)
      .set({
        status: decision === 'confirm' ? 'confirmed' : 'returned',
        reviewedBy: ctx.employee.id,
        reviewedAt: new Date(),
        reviewNote: note,
      })
      .where(eq(cashClosings.id, id))
      .returning();
    if (closing.closerId) {
      await notify(tx, [
        {
          companyId: ctx.company.id,
          employeeId: closing.closerId,
          kind: 'cash',
          title: `Sổ chốt ca ${decision === 'confirm' ? 'đã được xác nhận' : 'cần sửa'}`,
          body: [closing.shiftName, formatDate(closing.date).slice(0, 5), ...(note ? [note] : [])].join(
            ' · ',
          ),
          href: '#/toi',
        },
      ]);
    }
    await writeAudit(tx, actorOf(ctx), {
      action: `cash_closing.${decision}`,
      entity: 'cash_closing',
      entityId: id,
      before: closing,
      after,
    });
  });
}

/**
 * Quản trị viên sửa đầu ca khi nhân viên nhập nhầm (nhân viên không tự sửa được vì đã biết lệch). Sổ đã
 * chốt thì tính lại tổng sổ sách và lệch cuối ca theo đầu ca mới.
 */
export async function updateOpening(ctx: AuthContext, id: string, { opening, note }: CashOpeningInput) {
  await getDb().transaction(async (tx) => {
    const closing = await lockClosing(tx, ctx, id);
    const totals =
      closing.counted === null
        ? {}
        : (() => {
            const expected = expectedTotal({
              opening,
              cashRevenue: closing.cashRevenue ?? 0,
              expenses: [{ amount: closing.expenseTotal ?? 0 }],
            });
            return { expected, diff: cashDiff(closing.counted, expected) };
          })();
    const [after] = await tx
      .update(cashClosings)
      .set({ opening, openingNote: note, ...totals })
      .where(eq(cashClosings.id, id))
      .returning();
    await writeAudit(tx, actorOf(ctx), {
      action: 'cash_closing.opening',
      entity: 'cash_closing',
      entityId: id,
      before: closing,
      after,
    });
  });
}

/** Quản trị viên lấy phong bì đi: ghi người thu và giờ thu. */
export async function collectEnvelope(ctx: AuthContext, id: string) {
  await getDb().transaction(async (tx) => {
    const closing = await lockClosing(tx, ctx, id);
    if (closing.envelope <= 0) throw new ApiError(409, 'Sổ này không có phong bì');
    if (closing.envelopeCollectedAt) throw new ApiError(409, 'Phong bì này đã được thu');
    const [after] = await tx
      .update(cashClosings)
      .set({ envelopeCollectedBy: ctx.employee.id, envelopeCollectedAt: new Date() })
      .where(eq(cashClosings.id, id))
      .returning();
    await writeAudit(tx, actorOf(ctx), {
      action: 'cash_closing.collect_envelope',
      entity: 'cash_closing',
      entityId: id,
      before: closing,
      after,
    });
  });
}
