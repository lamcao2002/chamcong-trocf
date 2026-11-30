import 'server-only';
import { and, between, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { notFound } from '@/lib/api/errors';
import { scopeToCompany, scopeToStaff, type AuthContext } from '@/lib/auth/policy';
import { getDb } from '@/lib/db/client';
import {
  approvals,
  companies,
  employees,
  explanations,
  holidays,
  penalties,
  requests,
  scheduleCells,
  shifts,
} from '@/lib/db/schema';
import { vietnamToday } from '@/lib/domain/date';
import { nextPeriod, periodByKey, periodOf, previousPeriod } from '@/lib/domain/period';
import { requestSummary } from '@/lib/domain/request-text';
import { shiftSpanMinutes, toMinutes } from '@/lib/domain/shift';
import { daySymbol } from '@/lib/domain/symbols';
import {
  pickWeek,
  resolveRange,
  weekCellText,
  weeksIn,
  type TimesheetQuery,
} from '@/lib/domain/timesheet-view';
import { expectedShifts } from '@/lib/engine/expected-shifts';
import { addDays, atMinute } from '@/lib/engine/time';
import type { EngineShift } from '@/lib/engine/types';
import { canDecideOwn } from './approvals';
import { readDayRecords, staffInScope, type DayView } from './day';
import { approvableItems } from './inbox';
import { loadEmployeeRules } from './recompute';
import { shiftHoursLabel } from '@/lib/format';

const WEEK_DAYS = 7;

export async function periodFor(ctx: AuthContext, key: string | undefined, today: string) {
  const db = getDb();
  const [company] = await db
    .select({ cutoffDay: companies.cutoffDay })
    .from(companies)
    .where(eq(companies.id, ctx.company.id));
  const cutoffDay = company?.cutoffDay ?? null;
  const period = key ? periodByKey(key, cutoffDay) : periodOf(today, cutoffDay);
  const next = nextPeriod(period, cutoffDay);
  return {
    period,
    previousKey: previousPeriod(period, cutoffDay).key,
    nextKey: next.from <= today ? next.key : null,
    /** Kỳ chứa hôm nay, cho nút "Kỳ này". */
    currentKey: periodOf(today, cutoffDay).key,
  };
}

function datesOf(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** Cột tổng cộng từ chính các dòng tạo ra ô, nên lưới và tổng không thể lệch nhau. */
function totalsOf(records: readonly DayView[]) {
  let cong = 0;
  let lateMin = 0;
  let missing = 0;
  let otApproved = 0;
  let otPending = 0;
  for (const record of records) {
    cong += record.cong;
    lateMin += record.waivedLate ? 0 : record.lateMin;
    missing += record.missing;
    otApproved += record.otApproved;
    if (record.otState === 'cho_duyet') otPending += record.otProposed - record.otApproved;
  }
  return { cong: Math.round(cong * 100) / 100, lateMin, missing, otApproved, otPending };
}

function byDate(records: readonly DayView[]) {
  const groups = new Map<string, DayView[]>();
  for (const record of records) {
    const group = groups.get(record.date);
    if (group) group.push(record);
    else groups.set(record.date, [record]);
  }
  return groups;
}

async function rangeFor(ctx: AuthContext, query: TimesheetQuery, today: string) {
  const [company] = await getDb()
    .select({ cutoffDay: companies.cutoffDay })
    .from(companies)
    .where(eq(companies.id, ctx.company.id));
  return resolveRange(query, company?.cutoffDay ?? null, today);
}

type ShiftClock = { id: string; code: string; name: string; startTime: string; endTime: string };

/** Một dòng ngày công trong ô tuần: tên ca, chữ trạng thái, mốc để vẽ thanh giờ (TS-05). */
function weekRow(record: DayView, library: readonly ShiftClock[]) {
  const shift = library.find(({ id }) => id === record.shiftId);
  const start = shift ? toMinutes(shift.startTime) : null;
  return {
    shiftId: record.shiftId,
    shiftName: shift?.name ?? null,
    shiftCode: shift?.code ?? null,
    /** Khung giờ ca rút gọn, "07–12", "17:30–22". */
    shiftHours: shift ? shiftHoursLabel(shift.startTime, shift.endTime) : null,
    symbol: daySymbol([record]).key,
    text: weekCellText(record),
    congValue: record.cong,
    needsReview: record.needsReview,
    inAt: record.inAt,
    outAt: record.outAt,
    shiftStartAt: start === null ? null : atMinute(record.date, start),
    shiftEndAt: start === null ? null : atMinute(record.date, start + shiftSpanMinutes(shift!)),
  };
}

/** Lưới công của người trong phạm vi quản lý, theo kỳ lương, kỳ lệch hoặc khoảng tự chọn (US27). */
export async function getTimesheet(ctx: AuthContext, query: TimesheetQuery = {}, now: Date = new Date()) {
  const db = getDb();
  const today = vietnamToday(now);
  const range = await rangeFor(ctx, query, today);
  const { period } = range;
  const [staff, ownAllowed] = await Promise.all([staffInScope(ctx, period.from), canDecideOwn(db, ctx)]);
  const lastDay = period.to < today ? period.to : today;
  const records = await readDayRecords(
    db,
    ctx.company.id,
    staff.map(({ id }) => id),
    period.from,
    lastDay,
    now,
  );

  const perEmployee = new Map<string, DayView[]>();
  for (const record of records) {
    const group = perEmployee.get(record.employeeId);
    if (group) group.push(record);
    else perEmployee.set(record.employeeId, [record]);
  }

  const weeks = weeksIn(period.from, period.to);
  const week = pickWeek(weeks, query.week, today);
  // Theo tuần chỉ Quản trị viên duyệt loạt, và duyệt được cả ca Vắng
  const isWeek = query.view === 'week';
  const canBulk = !isWeek || ctx.employee.role === 'admin';
  const library = isWeek
    ? await db
        .select({
          id: shifts.id,
          code: shifts.code,
          name: shifts.name,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
        })
        .from(shifts)
        .where(scopeToCompany(ctx, shifts.companyId))
    : [];
  // Ô Theo tuần đánh dấu ngày có phiếu phạt còn hiệu lực
  const penalized =
    isWeek && staff.length > 0
      ? await db
          .select({ employeeId: penalties.employeeId, date: penalties.date, count: count() })
          .from(penalties)
          .where(
            and(
              eq(penalties.companyId, ctx.company.id),
              inArray(
                penalties.employeeId,
                staff.map(({ id }) => id),
              ),
              between(penalties.date, week.from, week.to),
              isNull(penalties.cancelledAt),
            ),
          )
          .groupBy(penalties.employeeId, penalties.date)
      : [];
  const penaltyCount = new Map(penalized.map((row) => [`${row.employeeId}|${row.date}`, row.count]));

  return {
    ...range,
    today,
    weeks,
    week: isWeek ? week : null,
    canBulk,
    dates: datesOf(period.from, period.to),
    employees: staff.map(({ id, name, positionName }) => {
      const own = perEmployee.get(id) ?? [];
      const days = byDate(own);
      return {
        id,
        name,
        positionName,
        cells: [...days].map(([date, rows]) => {
          const { key, label, title } = daySymbol(rows);
          // Cùng luật với Hộp việc: không tự duyệt việc của mình, trừ khi là Quản trị viên duy nhất
          const canApprove = canBulk && (id !== ctx.employee.id || ownAllowed);
          const approvable = canApprove
            ? rows.flatMap((row) => approvableItems(row, { absence: isWeek }))
            : [];
          return { date, symbol: key, label, title, shiftCount: rows.length, approvable };
        }),
        totals: totalsOf(own),
        weekDays: isWeek
          ? [...days]
              .filter(([date]) => date >= week.from && date <= week.to)
              .map(([date, rows]) => ({
                date,
                rows: rows.map((row) => weekRow(row, library)),
                penalties: penaltyCount.get(`${id}|${date}`) ?? 0,
              }))
          : [],
      };
    }),
  };
}

export type TimesheetView = Awaited<ReturnType<typeof getTimesheet>>;

/** Bảng công cả kỳ của một người, từng dòng theo ngày × ca (US28). */
export async function getEmployeeTimesheet(
  ctx: AuthContext,
  employeeId: string,
  query: TimesheetQuery = {},
  now: Date = new Date(),
) {
  const db = getDb();
  const today = vietnamToday(now);
  const [employee] = await db
    .select({ id: employees.id, name: employees.name })
    .from(employees)
    .where(
      and(
        eq(employees.id, employeeId),
        scopeToStaff(ctx, { companyId: employees.companyId, employeeId: employees.id }),
      ),
    );
  if (!employee) throw notFound('nhân viên');

  const { period, previousKey, nextKey } = await rangeFor(ctx, query, today);
  return {
    employee,
    period,
    previousKey,
    nextKey,
    ...(await ownRows(ctx, employeeId, period.from, period.to < today ? period.to : today, now)),
  };
}

export type EmployeeTimesheetView = Awaited<ReturnType<typeof getEmployeeTimesheet>>;

async function ownRows(ctx: AuthContext, employeeId: string, from: string, to: string, now: Date) {
  const db = getDb();
  const [records, library] = await Promise.all([
    readDayRecords(db, ctx.company.id, [employeeId], from, to, now),
    db
      .select({ id: shifts.id, name: shifts.name, startTime: shifts.startTime, endTime: shifts.endTime })
      .from(shifts)
      .where(scopeToCompany(ctx, shifts.companyId)),
  ]);
  const rows = [...records]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((record) => {
      const shift = library.find(({ id }) => id === record.shiftId);
      return {
        date: record.date,
        shiftId: record.shiftId,
        shiftName: shift?.name ?? null,
        /** "17:00–22:00". */
        shiftHours: shift ? `${shift.startTime.slice(0, 5)}–${shift.endTime.slice(0, 5)}` : null,
        status: record.status,
        inAt: record.inAt,
        outAt: record.outAt,
        workedMin: record.workedMin,
        cong: record.cong,
        lateMin: record.lateMin,
        earlyMin: record.earlyMin,
        otProposed: record.otProposed,
        otApproved: record.otApproved,
        needsReview: record.needsReview,
        notes: record.notes,
        flags: record.flags,
        waivedLate: record.waivedLate,
        waivedEarly: record.waivedEarly,
      };
    });
  return { rows, totals: totalsOf(records) };
}

/** Bảng công một kỳ của chính nhân viên: lịch tháng có chấm màu và chi tiết từng ngày (M3). */
export async function getMyTimesheet(ctx: AuthContext, periodKey?: string, now: Date = new Date()) {
  const today = vietnamToday(now);
  const employeeId = ctx.employee.id;
  const { period, previousKey, nextKey } = await periodFor(ctx, periodKey, today);
  const { rows, totals } = await ownRows(
    ctx,
    employeeId,
    period.from,
    period.to < today ? period.to : today,
    now,
  );
  const db = getDb();
  const [sent, requestRows, decided] = await Promise.all([
    db
      .select({
        date: explanations.date,
        shiftId: explanations.shiftId,
        reason: explanations.reason,
        status: explanations.status,
        sentAt: explanations.createdAt,
      })
      .from(explanations)
      .where(
        and(eq(explanations.employeeId, employeeId), between(explanations.date, period.from, period.to)),
      ),
    // Đơn đóng được lỗi của ca: quên chấm và muộn/sớm
    db
      .select({
        id: requests.id,
        type: requests.type,
        status: requests.status,
        date: requests.fromDate,
        payload: requests.payload,
        createdAt: requests.createdAt,
      })
      .from(requests)
      .where(
        and(
          eq(requests.employeeId, employeeId),
          inArray(requests.type, ['forgot', 'late_early']),
          between(requests.fromDate, period.from, period.to),
        ),
      )
      .orderBy(desc(requests.createdAt)),
    db
      .select({ date: approvals.date, shiftId: approvals.shiftId, note: approvals.note, at: approvals.at })
      .from(approvals)
      .where(
        and(
          eq(approvals.employeeId, employeeId),
          between(approvals.date, period.from, period.to),
          isNull(approvals.revokedAt),
        ),
      ),
  ]);
  const shiftNameOf = (shiftId: unknown) => rows.find((row) => row.shiftId === shiftId)?.shiftName ?? null;

  const dates = datesOf(period.from, period.to);
  return {
    period,
    previousKey,
    nextKey,
    today,
    totals,
    days: dates.map((date) => {
      const records = rows
        .filter((row) => row.date === date)
        .map((row) => ({
          ...row,
          explanation: sent.find((item) => item.date === date && item.shiftId === row.shiftId) ?? null,
          // Đơn muộn/sớm không ghi ca là cả ngày, áp cho mọi ca
          requests: requestRows
            .filter((item) => {
              const shiftId = (item.payload as { shiftId?: string | null }).shiftId ?? null;
              const wholeDay = item.type === 'late_early' && shiftId === null;
              return item.date === date && (wholeDay || shiftId === row.shiftId);
            })
            .map(({ id, type, status, payload, createdAt }) => ({
              id,
              type,
              status,
              kind: (payload as { kind?: string }).kind ?? null,
              summary: requestSummary(type, payload as Record<string, unknown>, shiftNameOf),
              createdAt,
            })),
          approval: decided.find((item) => item.date === date && item.shiftId === row.shiftId) ?? null,
        }));
      return { date, symbol: daySymbol(records).key, records };
    }),
  };
}

export type MyTimesheetView = Awaited<ReturnType<typeof getMyTimesheet>>;

/** Lịch một tuần của chính nhân viên (M3). */
export async function getMySchedule(ctx: AuthContext, week: string) {
  const db = getDb();
  const employeeId = ctx.employee.id;
  const dates = Array.from({ length: WEEK_DAYS }, (_, index) => addDays(week, index));
  const to = dates[WEEK_DAYS - 1]!;
  const [rules, library, cells, holidayRows] = await Promise.all([
    loadEmployeeRules(db, [employeeId]),
    db.select().from(shifts).where(scopeToCompany(ctx, shifts.companyId)),
    db
      .select()
      .from(scheduleCells)
      .where(and(eq(scheduleCells.employeeId, employeeId), between(scheduleCells.date, week, to))),
    db
      .select({ date: holidays.date, name: holidays.name })
      .from(holidays)
      .where(and(scopeToCompany(ctx, holidays.companyId), between(holidays.date, week, to))),
  ]);
  const employee = rules.get(employeeId)!;

  return {
    week,
    days: dates.map((date) => {
      const cell = cells.find((row) => row.date === date);
      const schedule = cell ? { shiftIds: cell.shiftIds, isOff: cell.isOff } : null;
      const expected = expectedShifts({ date, employee, schedule, shifts: library as EngineShift[] });
      return {
        date,
        isOff: expected.reason === 'off',
        holiday: holidayRows.find((row) => row.date === date)?.name ?? null,
        shifts: expected.shifts.map(({ id, name, startTime, endTime }) => ({
          id,
          name,
          startTime: startTime.slice(0, 5),
          endTime: endTime.slice(0, 5),
        })),
      };
    }),
  };
}

export type MyScheduleView = Awaited<ReturnType<typeof getMySchedule>>;
