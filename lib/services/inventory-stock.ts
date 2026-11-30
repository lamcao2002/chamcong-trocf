import 'server-only';
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ApiError, notFound } from '@/lib/api/errors';
import { writeAudit, type Tx } from '@/lib/audit';
import { scopeToCompany, scopeToStaff, type AuthContext } from '@/lib/auth/policy';
import { getDb } from '@/lib/db/client';
import {
  employees,
  inventoryItems,
  inventoryMoves,
  inventoryRequestLines,
  inventoryRequests,
  positions,
} from '@/lib/db/schema';
import { vietnamToday } from '@/lib/domain/date';
import {
  INVENTORY_REQUEST_LABELS,
  isMismatch,
  isStockKeeper,
  requestDelta,
  STOCK_POSITION_NAME,
} from '@/lib/domain/inventory';
import { editableUntil, REQUEST_EDIT_MINUTES } from '@/lib/domain/request-window';
import { addDays, atMinute } from '@/lib/engine/time';
import { formatDate, formatDecimal } from '@/lib/format';
import type { InventoryMovesQuery, InventoryRequestInput } from '@/lib/validation/inventory';
import type { DecisionInput } from '@/lib/validation/request';
import { actorOf } from './actor';
import { assertCanDecide } from './approvals';
import { notify } from './notifications';
import { assertOwned } from './references';
import { positionsOf } from './staff-positions';

type Reader = Pick<Tx, 'select'>;
type MoveType = (typeof inventoryMoves.$inferInsert)['type'];

// ——— Lịch sử biến động ———

type Move = {
  itemId: string;
  type: MoveType;
  /** Thay đổi số kho (vật dụng: số duy nhất) và số quầy, có dấu. */
  stock?: number;
  counter?: number;
  by: string | null;
  requestId?: string;
  reportId?: string;
  note?: string | null;
};

/**
 * Cộng thay đổi vào số của món rồi ghi một dòng lịch sử kèm số sau khi đổi. Cộng bằng SQL để hai giao
 * dịch cùng lúc không ghi đè nhau. Không đổi gì thì không ghi; món đã bị xoá thì bỏ qua.
 */
export async function moveStock(tx: Tx, ctx: AuthContext, move: Move): Promise<boolean> {
  const stock = move.stock ?? 0;
  const counter = move.counter ?? 0;
  if (!isMismatch(0, stock) && !isMismatch(0, counter)) return false;
  const [item] = await tx
    .update(inventoryItems)
    .set({
      quantity: sql`${inventoryItems.quantity} + ${stock}::numeric`,
      counterQuantity: sql`${inventoryItems.counterQuantity} + ${counter}::numeric`,
    })
    .where(and(eq(inventoryItems.id, move.itemId), scopeToCompany(ctx, inventoryItems.companyId)))
    .returning();
  if (!item) return false;
  await tx.insert(inventoryMoves).values({
    companyId: ctx.company.id,
    itemId: item.id,
    itemName: item.name,
    kind: item.kind,
    type: move.type,
    stockDelta: stock,
    counterDelta: counter,
    stockAfter: item.quantity,
    counterAfter: item.kind === 'nguyen_lieu' ? item.counterQuantity : null,
    by: move.by,
    requestId: move.requestId,
    reportId: move.reportId,
    note: move.note ?? null,
  });
  return true;
}

type ItemNumbers = Pick<
  typeof inventoryItems.$inferSelect,
  'id' | 'name' | 'kind' | 'quantity' | 'counterQuantity'
>;

/** Quản lý sửa số trong danh mục: ghi phần chênh lệch vào lịch sử, số đã đặt sẵn ở `after`. */
export async function recordCatalogChange(
  tx: Tx,
  ctx: AuthContext,
  before: Pick<ItemNumbers, 'quantity' | 'counterQuantity'> | null,
  after: ItemNumbers,
) {
  const stock = after.quantity - (before?.quantity ?? 0);
  const counter = after.counterQuantity - (before?.counterQuantity ?? 0);
  if (!isMismatch(0, stock) && !isMismatch(0, counter)) return;
  await tx.insert(inventoryMoves).values({
    companyId: ctx.company.id,
    itemId: after.id,
    itemName: after.name,
    kind: after.kind,
    type: 'sua_danh_muc',
    stockDelta: stock,
    counterDelta: counter,
    stockAfter: after.quantity,
    counterAfter: after.kind === 'nguyen_lieu' ? after.counterQuantity : null,
    by: ctx.employee.id,
    note: before ? null : 'Thêm vào danh mục',
  });
}

/** [Đề xuất] Lịch sử hiện chừng này dòng mới nhất theo bộ lọc. */
const MOVES_LIMIT = 300;

export async function listInventoryMoves(ctx: AuthContext, query: InventoryMovesQuery) {
  const rows = await getDb()
    .select({
      id: inventoryMoves.id,
      itemId: inventoryMoves.itemId,
      itemName: inventoryMoves.itemName,
      kind: inventoryMoves.kind,
      type: inventoryMoves.type,
      stockDelta: inventoryMoves.stockDelta,
      counterDelta: inventoryMoves.counterDelta,
      stockAfter: inventoryMoves.stockAfter,
      counterAfter: inventoryMoves.counterAfter,
      unit: inventoryItems.unit,
      counterUnit: inventoryItems.counterUnit,
      byName: employees.name,
      requestId: inventoryMoves.requestId,
      reportId: inventoryMoves.reportId,
      note: inventoryMoves.note,
      createdAt: inventoryMoves.createdAt,
    })
    .from(inventoryMoves)
    .leftJoin(inventoryItems, eq(inventoryItems.id, inventoryMoves.itemId))
    .leftJoin(employees, eq(employees.id, inventoryMoves.by))
    .where(
      and(
        scopeToCompany(ctx, inventoryMoves.companyId),
        query.itemId ? eq(inventoryMoves.itemId, query.itemId) : undefined,
        query.type ? eq(inventoryMoves.type, query.type) : undefined,
        query.from ? gte(inventoryMoves.createdAt, atMinute(query.from, 0)) : undefined,
        query.to ? lt(inventoryMoves.createdAt, atMinute(addDays(query.to, 1), 0)) : undefined,
      ),
    )
    .orderBy(desc(inventoryMoves.createdAt))
    .limit(MOVES_LIMIT);
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export type InventoryMoveView = Awaited<ReturnType<typeof listInventoryMoves>>[number];

// ——— Đơn kho ———

const requester = alias(employees, 'requester');
const decider = alias(employees, 'request_decider');

const requestQuery = (db: Reader) =>
  db
    .select({
      id: inventoryRequests.id,
      employeeId: inventoryRequests.employeeId,
      employeeName: requester.name,
      type: inventoryRequests.type,
      status: inventoryRequests.status,
      note: inventoryRequests.note,
      createdAt: inventoryRequests.createdAt,
      decidedAt: inventoryRequests.decidedAt,
      deciderName: decider.name,
      decisionNote: inventoryRequests.decisionNote,
    })
    .from(inventoryRequests)
    .innerJoin(requester, eq(requester.id, inventoryRequests.employeeId))
    .leftJoin(decider, eq(decider.id, inventoryRequests.decidedBy));

type RequestRow = Awaited<ReturnType<ReturnType<typeof requestQuery>['execute']>>[number];

const editWindowOf = (row: Pick<RequestRow, 'status' | 'createdAt'>, now: Date) =>
  editableUntil(
    {
      type: 'inventory',
      status: row.status,
      fromDate: vietnamToday(row.createdAt),
      createdAt: row.createdAt,
    },
    now,
  );

/** Đơn kèm dòng; `editableUntil` là hạn nhân viên còn xoá được đơn của mình. */
async function withLines(db: Reader, rows: readonly RequestRow[], now: Date) {
  const ids = rows.map(({ id }) => id);
  const lines =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(inventoryRequestLines)
          .where(inArray(inventoryRequestLines.requestId, ids))
          .orderBy(asc(inventoryRequestLines.sortOrder));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    editableUntil: editWindowOf(row, now)?.toISOString() ?? null,
    lines: lines
      .filter((line) => line.requestId === row.id)
      .map(({ id, itemId, name, unit, counterUnit, perUnit, quantity }) => ({
        id,
        itemId,
        name,
        unit,
        counterUnit,
        perUnit,
        quantity,
      })),
  }));
}

export type InventoryRequestView = Awaited<ReturnType<typeof withLines>>[number];

/** [Đề xuất] Màn quản lý hiện mọi đơn chờ và chừng này đơn đã xử lý gần nhất; tab Tôi hiện 20 đơn. */
const DECIDED_LIMIT = 100;
const MY_LIMIT = 20;

export async function listInventoryRequests(ctx: AuthContext, now: Date = new Date()) {
  const db = getDb();
  const scope = scopeToStaff(ctx, {
    companyId: inventoryRequests.companyId,
    employeeId: inventoryRequests.employeeId,
  });
  const [pending, decided] = await Promise.all([
    requestQuery(db)
      .where(and(scope, eq(inventoryRequests.status, 'pending')))
      .orderBy(desc(inventoryRequests.createdAt)),
    requestQuery(db)
      .where(and(scope, sql`${inventoryRequests.status} <> 'pending'`))
      .orderBy(desc(inventoryRequests.createdAt))
      .limit(DECIDED_LIMIT),
  ]);
  return withLines(db, [...pending, ...decided], now);
}

export async function listMyInventoryRequests(ctx: AuthContext, now: Date = new Date()) {
  const db = getDb();
  const rows = await requestQuery(db)
    .where(eq(inventoryRequests.employeeId, ctx.employee.id))
    .orderBy(desc(inventoryRequests.createdAt))
    .limit(MY_LIMIT);
  return withLines(db, rows, now);
}

/** Người này giữ vị trí Pha chế (chính hoặc phụ). */
export async function canKeepStock(db: Reader, ctx: AuthContext): Promise<boolean> {
  const [employee] = await db
    .select({ id: employees.id, positionId: employees.positionId })
    .from(employees)
    .where(eq(employees.id, ctx.employee.id));
  if (!employee) return false;
  const ids = (await positionsOf(db, [employee])).get(employee.id) ?? [];
  if (ids.length === 0) return false;
  const names = await db.select({ name: positions.name }).from(positions).where(inArray(positions.id, ids));
  return isStockKeeper(names.map(({ name }) => name));
}

/** Nhân viên mở sheet Tạo đơn: có được gửi đơn kho không, và nguyên liệu để chọn kèm số đang ở kho. */
export async function myStockOptions(ctx: AuthContext) {
  const db = getDb();
  const canRequest = await canKeepStock(db, ctx);
  const items = canRequest
    ? await db
        .select({
          id: inventoryItems.id,
          name: inventoryItems.name,
          unit: inventoryItems.unit,
          counterUnit: inventoryItems.counterUnit,
          perUnit: inventoryItems.perUnit,
          quantity: inventoryItems.quantity,
        })
        .from(inventoryItems)
        .where(and(eq(inventoryItems.companyId, ctx.company.id), eq(inventoryItems.kind, 'nguyen_lieu')))
        .orderBy(asc(inventoryItems.name))
    : [];
  return { canRequest, items };
}

export type StockOptions = Awaited<ReturnType<typeof myStockOptions>>;

type RequestLine = typeof inventoryRequestLines.$inferSelect;

/** Đơn đã duyệt đổi số kho, quầy của từng dòng; người làm đổi số là người tạo đơn. */
async function applyRequest(
  tx: Tx,
  ctx: AuthContext,
  request: Pick<typeof inventoryRequests.$inferSelect, 'id' | 'type' | 'employeeId' | 'note'>,
  lines: readonly RequestLine[],
) {
  for (const line of lines) {
    if (!line.itemId) continue;
    const delta = requestDelta(request.type, line.quantity, line.perUnit);
    await moveStock(tx, ctx, {
      itemId: line.itemId,
      type: request.type,
      stock: delta.stock,
      counter: delta.counter,
      by: request.employeeId,
      requestId: request.id,
      note: request.note,
    });
  }
}

/** Lấy từ kho không được vượt số đang ở kho; trả lỗi theo dòng để form chỉ đúng ô. */
function shortages(
  lines: readonly { itemId: string | null; quantity: number }[],
  stockOf: (itemId: string) => { quantity: number; unit: string } | undefined,
) {
  const fields: Record<string, string> = {};
  lines.forEach(({ itemId, quantity }, index) => {
    const item = itemId ? stockOf(itemId) : undefined;
    if (item && quantity - item.quantity > 0.004) {
      fields[`lines.${index}.quantity`] = `Kho chỉ còn ${formatDecimal(item.quantity)} ${item.unit}`;
    }
  });
  return fields;
}

/**
 * Tạo đơn kho. `direct` là quản lý tạo: ghi luôn và đổi số. Nhân viên phải giữ vị trí Pha chế, đơn chờ
 * quản lý duyệt.
 */
export async function createInventoryRequest(
  ctx: AuthContext,
  input: InventoryRequestInput,
  { direct }: { direct: boolean },
) {
  return getDb().transaction(async (tx) => {
    if (!direct && !(await canKeepStock(tx, ctx))) {
      throw new ApiError(403, `Chỉ nhân viên ${STOCK_POSITION_NAME} được gửi đơn kho`);
    }
    const ids = input.lines.map(({ itemId }) => itemId);
    await assertOwned(tx, ctx, inventoryItems, ids, 'lines');
    const items = await tx.select().from(inventoryItems).where(inArray(inventoryItems.id, ids)).for('update');
    const byId = new Map(items.map((item) => [item.id, item]));

    const notIngredient: Record<string, string> = {};
    input.lines.forEach(({ itemId }, index) => {
      if (byId.get(itemId)?.kind !== 'nguyen_lieu') {
        notIngredient[`lines.${index}.itemId`] = 'Chỉ nguyên liệu mới có kho, quầy';
      }
    });
    if (Object.keys(notIngredient).length > 0) {
      throw new ApiError(400, 'Đơn kho chỉ gồm nguyên liệu', notIngredient);
    }
    if (input.type === 'lay_tu_kho') {
      const short = shortages(input.lines, (id) => byId.get(id));
      if (Object.keys(short).length > 0) throw new ApiError(400, 'Kho không đủ', short);
    }

    const now = new Date();
    const [request] = await tx
      .insert(inventoryRequests)
      .values({
        companyId: ctx.company.id,
        employeeId: ctx.employee.id,
        type: input.type,
        note: input.note,
        ...(direct ? { status: 'approved' as const, decidedBy: ctx.employee.id, decidedAt: now } : {}),
      })
      .returning();
    const lines = await tx
      .insert(inventoryRequestLines)
      .values(
        input.lines.map(({ itemId, quantity }, sortOrder) => {
          const item = byId.get(itemId)!;
          return {
            requestId: request!.id,
            itemId,
            name: item.name,
            unit: item.unit,
            counterUnit: item.counterUnit ?? item.unit,
            perUnit: item.perUnit ?? 1,
            quantity,
            sortOrder,
          };
        }),
      )
      .returning();
    if (direct) await applyRequest(tx, ctx, request!, lines);
    await writeAudit(tx, actorOf(ctx), {
      action: 'inventory_request.create',
      entity: 'inventory_request',
      entityId: request!.id,
      after: { ...request, lines },
    });
    return request!;
  });
}

/** Duyệt thì đổi số kho, quầy; từ chối thì giữ nguyên. Nhân viên nhận thông báo. */
export async function decideInventoryRequest(
  ctx: AuthContext,
  id: string,
  { decision, note }: DecisionInput,
) {
  await getDb().transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(inventoryRequests)
      .where(
        and(
          eq(inventoryRequests.id, id),
          scopeToStaff(ctx, {
            companyId: inventoryRequests.companyId,
            employeeId: inventoryRequests.employeeId,
          }),
        ),
      )
      .for('update');
    if (!request) throw notFound('đơn kho');
    if (request.status !== 'pending') throw new ApiError(409, 'Đơn này đã được xử lý');
    await assertCanDecide(tx, ctx, request.employeeId);

    const lines = await tx
      .select()
      .from(inventoryRequestLines)
      .where(eq(inventoryRequestLines.requestId, id))
      .orderBy(asc(inventoryRequestLines.sortOrder));
    if (decision === 'approve' && request.type === 'lay_tu_kho') {
      const ids = lines.flatMap(({ itemId }) => (itemId ? [itemId] : []));
      const items =
        ids.length === 0
          ? []
          : await tx.select().from(inventoryItems).where(inArray(inventoryItems.id, ids)).for('update');
      const short = shortages(lines, (itemId) => items.find((item) => item.id === itemId));
      if (Object.keys(short).length > 0) {
        throw new ApiError(409, `Kho không đủ để duyệt: ${Object.values(short).join('; ')}`);
      }
    }
    if (decision === 'approve') await applyRequest(tx, ctx, request, lines);

    const [after] = await tx
      .update(inventoryRequests)
      .set({
        status: decision === 'approve' ? 'approved' : 'rejected',
        decidedBy: ctx.employee.id,
        decidedAt: new Date(),
        decisionNote: note || null,
      })
      .where(eq(inventoryRequests.id, id))
      .returning();
    const label = INVENTORY_REQUEST_LABELS[request.type];
    await notify(tx, [
      {
        companyId: ctx.company.id,
        employeeId: request.employeeId,
        kind: 'inventory',
        title: `Đơn ${label.toLowerCase()} ${decision === 'approve' ? 'đã được duyệt' : 'bị từ chối'}`,
        body: [formatDate(vietnamToday(request.createdAt)).slice(0, 5), ...(note ? [note] : [])].join(' · '),
        href: '#/toi',
      },
    ]);
    await writeAudit(tx, actorOf(ctx), {
      action: `inventory_request.${decision}`,
      entity: 'inventory_request',
      entityId: id,
      before: request,
      after,
    });
  });
}

/** Nhân viên xoá đơn của mình khi còn chờ, trong 10 phút đầu; gửi sai thì xoá rồi gửi lại. */
export async function deleteMyInventoryRequest(ctx: AuthContext, id: string, now: Date = new Date()) {
  await getDb().transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(inventoryRequests)
      .where(and(eq(inventoryRequests.id, id), eq(inventoryRequests.employeeId, ctx.employee.id)))
      .for('update');
    if (!request) throw notFound('đơn kho');
    if (request.status !== 'pending') throw new ApiError(409, 'Đơn đã được xử lý, không xoá được nữa');
    if (!editWindowOf(request, now)) {
      throw new ApiError(409, `Đã quá ${REQUEST_EDIT_MINUTES} phút từ lúc gửi, không xoá được nữa`);
    }
    const lines = await tx
      .select()
      .from(inventoryRequestLines)
      .where(eq(inventoryRequestLines.requestId, id));
    await tx.delete(inventoryRequests).where(eq(inventoryRequests.id, id));
    await writeAudit(tx, actorOf(ctx), {
      action: 'inventory_request.delete',
      entity: 'inventory_request',
      entityId: id,
      before: { ...request, lines },
    });
  });
}

/**
 * Đơn kho còn chờ của một người, cộng theo món: số sổ sách lúc người đó kiểm có tính các đơn này, để
 * duyệt đơn sau lúc kiểm không bị tính hai lần.
 */
export async function pendingDeltas(db: Reader, employeeId: string) {
  const rows = await db
    .select({
      type: inventoryRequests.type,
      itemId: inventoryRequestLines.itemId,
      quantity: inventoryRequestLines.quantity,
      perUnit: inventoryRequestLines.perUnit,
    })
    .from(inventoryRequestLines)
    .innerJoin(inventoryRequests, eq(inventoryRequests.id, inventoryRequestLines.requestId))
    .where(and(eq(inventoryRequests.employeeId, employeeId), eq(inventoryRequests.status, 'pending')));
  const totals = new Map<string, { stock: number[]; counter: number[] }>();
  for (const { type, itemId, quantity, perUnit } of rows) {
    if (!itemId) continue;
    const delta = requestDelta(type, quantity, perUnit);
    const entry = totals.get(itemId) ?? { stock: [], counter: [] };
    entry.stock.push(delta.stock);
    entry.counter.push(delta.counter);
    totals.set(itemId, entry);
  }
  return totals;
}
