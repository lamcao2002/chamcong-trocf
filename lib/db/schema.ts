/**
 * Lược đồ CSDL (Drizzle) — 21 bảng theo PRD MVP, thêm `notifications`, `employee_positions`, `schedule_drafts`, `position_covers`.
 *
 * Quy ước:
 * - Mọi bảng có `company_id`, trừ `companies` và 4 bảng nối thuần (lọc qua bảng cha).
 * - Thời điểm `timestamptz`, ngày `date`, tiền `bigint` đồng, hệ số OT là số nguyên phần trăm.
 * - Bật RLS, không có policy: Data API của Supabase không đọc được, app vẫn đọc vì là chủ bảng.
 *
 * Phần thêm so với bảng cột của PRD (ghi vào PRD khi review schema):
 * - employees.failed_pin_attempts, locked_until: khoá 15 phút sau 5 lần sai (US01).
 * - employees.left_date: ngày cuối còn làm; tính lại công không xoá ngày trước đó (US13, T52, T53).
 * - day_records.off_day, is_holiday, waived_late, waived_early, suggestion: đầu ra bước D–F của
 *   đặc tả ngày công; Lương và Hộp việc chỉ đọc `day_records`.
 * - `shift_id` của day_records, explanations, approvals được NULL: dòng theo ngày không gắn ca
 *   (lần chấm ngoài cửa sổ ghép — T32). Unique dùng NULLS NOT DISTINCT, cần PostgreSQL 15+.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { PenaltyEvidence, PenaltyIssue } from '../domain/penalties';

export const graceModeEnum = pgEnum('grace_mode', ['toan_bo', 'phan_vuot']);
export const shiftCalcEnum = pgEnum('shift_calc', ['block', 'actual', 'actual_strict']);
export const shiftModeEnum = pgEnum('shift_mode', ['fixed', 'flexible']);
export const payTypeEnum = pgEnum('pay_type', ['month', 'hour', 'unit']);
export const employeeStatusEnum = pgEnum('employee_status', ['active', 'left']);
export const contractTypeEnum = pgEnum('contract_type', ['full_time', 'part_time', 'intern', 'collaborator']);
export const roleEnum = pgEnum('role', ['app', 'manager', 'hr', 'admin']);
export const sessionKindEnum = pgEnum('session_kind', ['admin', 'app']);
export const punchTypeEnum = pgEnum('punch_type', ['in', 'out']);
export const requestTypeEnum = pgEnum('request_type', [
  'leave',
  'forgot',
  'overtime',
  'late_early',
  'shift_swap',
  'shift_register',
  'shift_pass',
]);
export const requestStatusEnum = pgEnum('request_status', ['pending', 'approved', 'rejected']);
export const dayStatusEnum = pgEnum('day_status', [
  'chua_toi',
  'dang_lam',
  'vang',
  'thieu_gio',
  'sai_ca',
  'ngoai_vung',
  'ngoai_lich',
  'ot_cho',
  'muon',
  'nua_cong',
  'du',
  'nghi_phep',
  'le',
  'nghi',
]);
export const otStateEnum = pgEnum('ot_state', ['none', 'cho_duyet', 'da_duyet']);
export const adjustmentKindEnum = pgEnum('adjustment_kind', ['bonus', 'penalty']);

/** Phần lương ghi đè riêng của nhân viên; trường bỏ trống thì theo vị trí. */
/** Mã ca → mã vị trí. */
export type ShiftPositions = Record<string, string>;

export type PayOverride = {
  payType?: (typeof payTypeEnum.enumValues)[number];
  payAmount?: number;
  stdDays?: number;
  leaveDays?: number;
  otWeekday?: number;
  otSaturday?: number;
  otOffday?: number;
  otHoliday?: number;
};

const ALL_WEEK = sql`'{0,1,2,3,4,5,6}'::integer[]`;

const id = () => uuid('id').primaryKey().defaultRandom();
const companyId = () =>
  uuid('company_id')
    .notNull()
    .references(() => companies.id);
const employeeId = () =>
  uuid('employee_id')
    .notNull()
    .references(() => employees.id);
const money = (name: string) => bigint(name, { mode: 'number' });
const cong = (name: string) => numeric(name, { precision: 4, scale: 2, mode: 'number' });
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();

export const companies = pgTable(
  'companies',
  {
    id: id(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    address: text('address'),
    appName: text('app_name'),
    brandColor: text('brand_color'),
    workDays: integer('work_days').array().notNull().default(ALL_WEEK),
    graceMode: graceModeEnum('grace_mode').notNull().default('toan_bo'),
    otBefore: boolean('ot_before').notNull().default(false),
    otMin: integer('ot_min').notNull().default(30),
    otFromRequest: boolean('ot_from_request').notNull().default(true),
    /** NULL = kỳ lương tròn tháng. */
    cutoffDay: integer('cutoff_day'),
    /** Bật thì mỗi tài khoản chỉ chấm công được trên một điện thoại. */
    deviceBinding: boolean('device_binding').notNull().default(false),
    /** Số sẹo trong một kỳ lương thì cảnh báo; NULL = tắt. */
    scarThreshold: integer('scar_threshold'),
    createdAt: createdAt(),
  },
  (t) => [
    check('companies_cutoff_day_range', sql`${t.cutoffDay} between 1 and 31`),
    check('companies_scar_threshold_range', sql`${t.scarThreshold} between 1 and 99`),
  ],
).enableRLS();

export const locations = pgTable(
  'locations',
  {
    id: id(),
    companyId: companyId(),
    name: text('name').notNull(),
    address: text('address'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    radiusM: integer('radius_m').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('locations_company_idx').on(t.companyId),
    check('locations_radius_range', sql`${t.radiusM} between 30 and 500`),
  ],
).enableRLS();

export const shifts = pgTable(
  'shifts',
  {
    id: id(),
    companyId: companyId(),
    /** Bất biến khi đã có lịch hoặc lần chấm (kiểm ở API, US05). */
    code: text('code').notNull(),
    name: text('name').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    breakStart: time('break_start'),
    breakEnd: time('break_end'),
    overnight: boolean('overnight').notNull().default(false),
    calc: shiftCalcEnum('calc').notNull().default('block'),
    stdHours: numeric('std_hours', { precision: 4, scale: 2, mode: 'number' }).notNull(),
    minFull: integer('min_full').notNull(),
    minHalf: integer('min_half').notNull(),
    graceMin: integer('grace_min').notNull().default(0),
    /** NULL = lấy `companies.ot_min`. */
    minOt: integer('min_ot'),
    isPart: boolean('is_part').notNull().default(false),
    noLateCheck: boolean('no_late_check').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    unique('shifts_company_code_unique').on(t.companyId, t.code),
    check('shifts_min_half_le_full', sql`${t.minHalf} <= ${t.minFull}`),
  ],
).enableRLS();

export const positions = pgTable(
  'positions',
  {
    id: id(),
    companyId: companyId(),
    name: text('name').notNull(),
    shiftMode: shiftModeEnum('shift_mode').notNull(),
    fixedShiftId: uuid('fixed_shift_id').references(() => shifts.id),
    workDays: integer('work_days').array().notNull().default(ALL_WEEK),
    anyLocation: boolean('any_location').notNull().default(false),
    payType: payTypeEnum('pay_type').notNull(),
    payAmount: money('pay_amount').notNull(),
    stdDays: integer('std_days').notNull().default(26),
    leaveDays: integer('leave_days').notNull().default(12),
    otWeekday: integer('ot_weekday').notNull().default(150),
    /** NULL = dùng `ot_weekday` (đặc tả: Thứ Bảy nghỉ để trống là 150%). */
    otSaturday: integer('ot_saturday'),
    otOffday: integer('ot_offday').notNull().default(200),
    otHoliday: integer('ot_holiday').notNull().default(300),
    createdAt: createdAt(),
  },
  (t) => [
    index('positions_company_idx').on(t.companyId),
    check('positions_fixed_shift', sql`(${t.shiftMode} = 'fixed') = (${t.fixedShiftId} is not null)`),
  ],
).enableRLS();

export const positionShifts = pgTable(
  'position_shifts',
  {
    positionId: uuid('position_id')
      .notNull()
      .references(() => positions.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id),
  },
  (t) => [primaryKey({ columns: [t.positionId, t.shiftId] })],
).enableRLS();

/** Vị trí `position_id` làm thay được vị trí `covers_id`, vd Pha chế làm thay Phục vụ; dùng khi pass ca. */
export const positionCovers = pgTable(
  'position_covers',
  {
    positionId: uuid('position_id')
      .notNull()
      .references(() => positions.id, { onDelete: 'cascade' }),
    coversId: uuid('covers_id')
      .notNull()
      .references(() => positions.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.positionId, t.coversId] })],
).enableRLS();

export const positionLocations = pgTable(
  'position_locations',
  {
    positionId: uuid('position_id')
      .notNull()
      .references(() => positions.id, { onDelete: 'cascade' }),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.positionId, t.locationId] })],
).enableRLS();

export const employees = pgTable(
  'employees',
  {
    id: id(),
    companyId: companyId(),
    /** Luôn lưu chữ thường để đăng nhập không phân biệt hoa thường. */
    email: text('email').notNull(),
    name: text('name').notNull(),
    pinHash: text('pin_hash').notNull(),
    failedPinAttempts: integer('failed_pin_attempts').notNull().default(0),
    lockedUntil: timestamptz('locked_until'),
    /** Băm của cookie thiết bị, gắn ở lần chấm đầu tiên. */
    deviceHash: text('device_hash'),
    deviceBoundAt: timestamptz('device_bound_at'),
    status: employeeStatusEnum('status').notNull().default('active'),
    leftDate: date('left_date'),
    contract: contractTypeEnum('contract').notNull().default('full_time'),
    onboardDate: date('onboard_date').notNull(),
    role: roleEnum('role').notNull().default('app'),
    managerId: uuid('manager_id').references((): AnyPgColumn => employees.id),
    positionId: uuid('position_id').references(() => positions.id),
    payOverride: jsonb('pay_override').$type<PayOverride>(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('employees_company_email_unique').on(t.companyId, t.email),
    unique('employees_company_device_unique').on(t.companyId, t.deviceHash),
    index('employees_manager_idx').on(t.managerId),
    check('employees_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('employees_left_date', sql`(${t.status} = 'left') = (${t.leftDate} is not null)`),
  ],
).enableRLS();

/** Vị trí phụ: `employees.position_id` vẫn là vị trí chính, dòng ở đây là những việc làm thêm được. */
export const employeePositions = pgTable(
  'employee_positions',
  {
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    positionId: uuid('position_id')
      .notNull()
      .references(() => positions.id),
    /** Lương riêng của người này ở vị trí phụ, cùng đơn vị với vị trí (giờ hoặc công); NULL = theo vị trí. */
    payAmount: money('pay_amount'),
  },
  (t) => [primaryKey({ columns: [t.employeeId, t.positionId] })],
).enableRLS();

export const employeeShifts = pgTable(
  'employee_shifts',
  {
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id),
  },
  (t) => [primaryKey({ columns: [t.employeeId, t.shiftId] })],
).enableRLS();

export const employeeLocations = pgTable(
  'employee_locations',
  {
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.employeeId, t.locationId] })],
).enableRLS();

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    companyId: companyId(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    kind: sessionKindEnum('kind').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_employee_idx').on(t.employeeId)],
).enableRLS();

export const holidays = pgTable(
  'holidays',
  {
    id: id(),
    companyId: companyId(),
    date: date('date').notNull(),
    name: text('name').notNull(),
  },
  (t) => [unique('holidays_company_date_unique').on(t.companyId, t.date)],
).enableRLS();

export const scheduleCells = pgTable(
  'schedule_cells',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    date: date('date').notNull(),
    shiftIds: uuid('shift_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    isOff: boolean('is_off').notNull().default(false),
    /** Vị trí của từng ca trong ô; ca không có trong đây là vị trí chính của nhân viên. */
    positions: jsonb('positions').$type<ShiftPositions>().notNull().default({}),
  },
  (t) => [
    unique('schedule_cells_employee_date_unique').on(t.employeeId, t.date),
    index('schedule_cells_company_date_idx').on(t.companyId, t.date),
  ],
).enableRLS();

/**
 * Lịch đã lưu nhưng chưa công bố: mỗi dòng là cả ô như sẽ công bố. Nhân viên, Bảng công và Lương chỉ
 * đọc `schedule_cells`; Công bố chép dòng ở đây sang rồi xoá.
 */
export const scheduleDrafts = pgTable(
  'schedule_drafts',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    date: date('date').notNull(),
    shiftIds: uuid('shift_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    isOff: boolean('is_off').notNull().default(false),
    positions: jsonb('positions').$type<ShiftPositions>().notNull().default({}),
    /** Đơn đăng ký đã nhận vào nháp; Công bố mới chuyển chúng sang Đã nhận. */
    registrationIds: uuid('registration_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('schedule_drafts_employee_date_unique').on(t.employeeId, t.date),
    index('schedule_drafts_company_date_idx').on(t.companyId, t.date),
  ],
).enableRLS();

export const requests = pgTable(
  'requests',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    type: requestTypeEnum('type').notNull(),
    payload: jsonb('payload').notNull().default({}),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    reason: text('reason'),
    status: requestStatusEnum('status').notNull().default('pending'),
    decidedBy: uuid('decided_by').references(() => employees.id),
    /** Người được pass ca; họ đồng ý hoặc từ chối thay cho quản lý. */
    targetEmployeeId: uuid('target_employee_id').references(() => employees.id),
    decidedAt: timestamptz('decided_at'),
    rejectNote: text('reject_note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('requests_company_status_idx').on(t.companyId, t.status),
    index('requests_employee_from_idx').on(t.employeeId, t.fromDate),
  ],
).enableRLS();

export const attendanceLogs = pgTable(
  'attendance_logs',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    at: timestamptz('at').notNull(),
    type: punchTypeEnum('type').notNull(),
    chosenShiftId: uuid('chosen_shift_id').references(() => shifts.id),
    // Toạ độ để trống với lần chấm tổng hợp từ đơn quên chấm
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    accuracyM: doublePrecision('accuracy_m'),
    inZone: boolean('in_zone'),
    distanceM: doublePrecision('distance_m'),
    locationId: uuid('location_id').references(() => locations.id),
    synthetic: boolean('synthetic').notNull().default(false),
    sourceRequestId: uuid('source_request_id').references(() => requests.id),
  },
  (t) => [
    index('attendance_logs_employee_at_idx').on(t.employeeId, t.at),
    index('attendance_logs_company_at_idx').on(t.companyId, t.at),
  ],
).enableRLS();

export const explanations = pgTable(
  'explanations',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    date: date('date').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id),
    reason: text('reason').notNull(),
    status: requestStatusEnum('status').notNull().default('pending'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('explanations_employee_date_shift_unique').on(t.employeeId, t.date, t.shiftId).nullsNotDistinct(),
  ],
).enableRLS();

export const approvals = pgTable(
  'approvals',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    date: date('date').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id),
    /** NULL = theo hệ thống. */
    congOverride: cong('cong_override'),
    /** NULL = không đổi; 0 = không tính OT. */
    otMinutes: integer('ot_minutes'),
    approveMissing: boolean('approve_missing').notNull().default(false),
    waiveLate: boolean('waive_late').notNull().default(false),
    waiveEarly: boolean('waive_early').notNull().default(false),
    confirmShiftId: uuid('confirm_shift_id').references(() => shifts.id),
    approveGps: boolean('approve_gps').notNull().default(false),
    /** Hệ số tiền của ca, chỉ áp cho lương giờ; NULL = mặc định 1. */
    payFactor: cong('pay_factor'),
    note: text('note'),
    /** NULL khi người quyết định đã bị xoá: quyết định vẫn giữ để công của người khác không đổi. */
    by: uuid('by').references(() => employees.id),
    at: timestamptz('at').notNull().defaultNow(),
    /** Hoàn duyệt: giữ dòng để truy vết, chỉ dòng chưa thu hồi mới có hiệu lực. */
    revokedAt: timestamptz('revoked_at'),
  },
  (t) => [
    // Index thay cho unique NULLS NOT DISTINCT vì Drizzle chưa hỗ trợ tuỳ chọn này trên index
    uniqueIndex('approvals_active_unique')
      .on(t.employeeId, t.date, sql`coalesce(${t.shiftId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`${t.revokedAt} is null`),
  ],
).enableRLS();

export const dayRecords = pgTable(
  'day_records',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    date: date('date').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id),
    status: dayStatusEnum('status').notNull(),
    inAt: timestamptz('in_at'),
    outAt: timestamptz('out_at'),
    workedMin: integer('worked_min').notNull().default(0),
    cong: cong('cong').notNull().default(0),
    expectedCong: cong('expected_cong').notNull().default(0),
    lateMin: integer('late_min').notNull().default(0),
    earlyMin: integer('early_min').notNull().default(0),
    waivedLate: boolean('waived_late').notNull().default(false),
    waivedEarly: boolean('waived_early').notNull().default(false),
    otProposed: integer('ot_proposed').notNull().default(0),
    otApproved: integer('ot_approved').notNull().default(0),
    otState: otStateEnum('ot_state').notNull().default('none'),
    payFactor: cong('pay_factor').notNull().default(1),
    missing: integer('missing').notNull().default(0),
    offDay: boolean('off_day').notNull().default(false),
    isHoliday: boolean('is_holiday').notNull().default(false),
    flags: text('flags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    needsReview: boolean('needs_review').notNull().default(false),
    suggestion: jsonb('suggestion'),
    notes: jsonb('notes').notNull().default([]),
    computedAt: timestamptz('computed_at').notNull().defaultNow(),
  },
  (t) => [
    unique('day_records_employee_date_shift_unique').on(t.employeeId, t.date, t.shiftId).nullsNotDistinct(),
    index('day_records_company_date_idx').on(t.companyId, t.date),
  ],
).enableRLS();

export const adjustments = pgTable(
  'adjustments',
  {
    id: id(),
    companyId: companyId(),
    periodKey: text('period_key').notNull(),
    employeeId: employeeId(),
    kind: adjustmentKindEnum('kind').notNull(),
    amount: money('amount').notNull(),
    note: text('note').notNull(),
    /** NULL khi người quyết định đã bị xoá: quyết định vẫn giữ để công của người khác không đổi. */
    by: uuid('by').references(() => employees.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('adjustments_company_period_idx').on(t.companyId, t.periodKey),
    check('adjustments_amount_positive', sql`${t.amount} > 0`),
  ],
).enableRLS();

export const payrollPeriods = pgTable(
  'payroll_periods',
  {
    id: id(),
    companyId: companyId(),
    periodKey: text('period_key').notNull(),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    published: boolean('published').notNull().default(false),
    publishedAt: timestamptz('published_at'),
    publishedBy: uuid('published_by').references(() => employees.id),
    stale: boolean('stale').notNull().default(false),
  },
  (t) => [unique('payroll_periods_company_key_unique').on(t.companyId, t.periodKey)],
).enableRLS();

export const payslips = pgTable(
  'payslips',
  {
    id: id(),
    companyId: companyId(),
    periodId: uuid('period_id')
      .notNull()
      .references(() => payrollPeriods.id),
    employeeId: employeeId(),
    net: money('net').notNull(),
    lines: jsonb('lines').notNull(),
    summary: jsonb('summary').notNull(),
    publishedAt: timestamptz('published_at').notNull(),
  },
  (t) => [unique('payslips_period_employee_unique').on(t.periodId, t.employeeId)],
).enableRLS();

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** Tab cần mở trong app nhân viên. */
    href: text('href').notNull(),
    readAt: timestamptz('read_at'),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_employee_created_idx').on(t.employeeId, t.createdAt)],
).enableRLS();

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    companyId: companyId(),
    /** NULL = hệ thống. */
    actorId: uuid('actor_id').references(() => employees.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (t) => [index('audit_logs_company_at_idx').on(t.companyId, t.at)],
).enableRLS();

const quantity = (name: string) => numeric(name, { precision: 12, scale: 2, mode: 'number' });

export const inventoryKindEnum = pgEnum('inventory_kind', ['vat_dung', 'nguyen_lieu']);
/** Nơi để nguyên liệu: kho là hàng chưa mở, quầy là hàng đang dùng. */
export const inventoryLocationEnum = pgEnum('inventory_location', ['kho', 'quay']);
export const inventoryRequestTypeEnum = pgEnum('inventory_request_type', ['nhap_kho', 'lay_tu_kho']);
export const inventoryMoveTypeEnum = pgEnum('inventory_move_type', [
  'nhap_kho',
  'lay_tu_kho',
  'kiem_kho',
  'kiem_quay',
  'sua_danh_muc',
]);

/**
 * Danh mục món cần kiểm kê của quán. Vật dụng chỉ có `quantity`. Nguyên liệu: `quantity` là số ở kho theo
 * `unit` (hộp, chai, gam), `counter_quantity` là số ở quầy theo `counter_unit` (ml, gam), 1 `unit` =
 * `per_unit` `counter_unit`.
 */
export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: id(),
    companyId: companyId(),
    /** Cột của bản đầu (mỗi vị trí một danh sách); migration 0010 chuyển sang phiếu và để NULL, không dùng nữa. */
    positionId: uuid('position_id').references(() => positions.id, { onDelete: 'cascade' }),
    kind: inventoryKindEnum('kind').notNull().default('vat_dung'),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    quantity: quantity('quantity').notNull().default(0),
    /** Đơn vị ở quầy; NULL với vật dụng. */
    counterUnit: text('counter_unit'),
    /** Một đơn vị kho bằng chừng này đơn vị quầy; NULL với vật dụng. */
    perUnit: quantity('per_unit'),
    counterQuantity: quantity('counter_quantity').notNull().default(0),
    /** Ghi chú của quản lý: để ở đâu, đếm thế nào. */
    note: text('note'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('inventory_items_position_idx').on(t.companyId, t.positionId),
    check(
      'inventory_items_ingredient_units',
      sql`${t.kind} = 'vat_dung' or (${t.counterUnit} is not null and ${t.perUnit} > 0)`,
    ),
  ],
).enableRLS();

/** Phiếu kiểm kê: một nhóm món lấy từ danh mục, dành cho một hoặc nhiều vị trí. */
export const inventorySheets = pgTable(
  'inventory_sheets',
  {
    id: id(),
    companyId: companyId(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('inventory_sheets_company_idx').on(t.companyId)],
).enableRLS();

export const inventorySheetPositions = pgTable(
  'inventory_sheet_positions',
  {
    sheetId: uuid('sheet_id')
      .notNull()
      .references(() => inventorySheets.id, { onDelete: 'cascade' }),
    positionId: uuid('position_id')
      .notNull()
      .references(() => positions.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.sheetId, t.positionId] })],
).enableRLS();

/** Món trong phiếu theo thứ tự đếm; xoá món khỏi danh mục thì tự rời mọi phiếu. */
export const inventorySheetItems = pgTable(
  'inventory_sheet_items',
  {
    sheetId: uuid('sheet_id')
      .notNull()
      .references(() => inventorySheets.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.sheetId, t.itemId] })],
).enableRLS();

/**
 * Một lần kiểm kê một phiếu của một người trong một ca: gắn với lần VÀO CA đang mở nên mỗi ca gửi mỗi
 * phiếu một lần. Tên phiếu, tên vị trí chụp lại để báo cáo cũ còn đọc được khi phiếu, vị trí bị xoá.
 */
export const inventoryReports = pgTable(
  'inventory_reports',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    punchInId: uuid('punch_in_id')
      .notNull()
      .references(() => attendanceLogs.id),
    sheetId: uuid('sheet_id').references(() => inventorySheets.id, { onDelete: 'set null' }),
    sheetName: text('sheet_name').notNull(),
    /** Vị trí của ca lúc gửi. */
    positionId: uuid('position_id').references(() => positions.id, { onDelete: 'set null' }),
    positionName: text('position_name').notNull(),
    /** Kiểm kho đối chiếu số chưa mở; kiểm quầy ra lượng đã dùng. Báo cáo trước 0013 là kiểm kho. */
    location: inventoryLocationEnum('location').notNull().default('kho'),
    date: date('date').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id, { onDelete: 'set null' }),
    status: requestStatusEnum('status').notNull().default('pending'),
    decidedBy: uuid('decided_by').references(() => employees.id),
    decidedAt: timestamptz('decided_at'),
    decisionNote: text('decision_note'),
    createdAt: createdAt(),
    updatedAt: timestamptz('updated_at'),
  },
  (t) => [
    unique('inventory_reports_punch_sheet_location_unique').on(t.punchInId, t.sheetId, t.location),
    index('inventory_reports_company_status_idx').on(t.companyId, t.status, t.date),
    index('inventory_reports_employee_idx').on(t.employeeId, t.createdAt),
  ],
).enableRLS();

/** Từng dòng của lần kiểm kê; loại, tên, đơn vị, số hiện có chụp lúc gửi. Lọc công ty qua `inventory_reports`. */
export const inventoryReportLines = pgTable(
  'inventory_report_lines',
  {
    id: id(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => inventoryReports.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id').references(() => inventoryItems.id, { onDelete: 'set null' }),
    kind: inventoryKindEnum('kind').notNull().default('vat_dung'),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    expected: quantity('expected').notNull(),
    counted: quantity('counted').notNull(),
    /** Kiểm quầy: lượng đã dùng trong ca, `expected - counted`; âm là đếm dư. NULL với kiểm kho. */
    used: quantity('used'),
    /** Lý do lệch của nhân viên: kiểm kho khi `counted` khác `expected`, kiểm quầy khi đếm dư. */
    note: text('note'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('inventory_report_lines_report_idx').on(t.reportId)],
).enableRLS();

/**
 * Đơn kho của nguyên liệu: nhập kho (mua về) hoặc lấy từ kho ra quầy. Pha chế gửi thì chờ quản lý duyệt,
 * quản lý tạo thì ghi luôn. Chỉ đơn đã duyệt mới đổi số kho, quầy.
 */
export const inventoryRequests = pgTable(
  'inventory_requests',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    type: inventoryRequestTypeEnum('type').notNull(),
    status: requestStatusEnum('status').notNull().default('pending'),
    note: text('note'),
    decidedBy: uuid('decided_by').references(() => employees.id),
    decidedAt: timestamptz('decided_at'),
    decisionNote: text('decision_note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('inventory_requests_company_status_idx').on(t.companyId, t.status, t.createdAt),
    index('inventory_requests_employee_idx').on(t.employeeId, t.createdAt),
  ],
).enableRLS();

/** Dòng đơn kho theo đơn vị kho; tên, đơn vị, hệ số chụp lúc gửi. Lọc công ty qua `inventory_requests`. */
export const inventoryRequestLines = pgTable(
  'inventory_request_lines',
  {
    id: id(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => inventoryRequests.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id').references(() => inventoryItems.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    counterUnit: text('counter_unit').notNull(),
    perUnit: quantity('per_unit').notNull(),
    quantity: quantity('quantity').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('inventory_request_lines_request_idx').on(t.requestId)],
).enableRLS();

/**
 * Lịch sử biến động: mỗi lần số kho, quầy của một món đổi là một dòng, kèm số sau khi đổi. Vật dụng chỉ
 * có `stock_*`. Tên món chụp lại để lịch sử còn đọc được khi món bị xoá.
 */
export const inventoryMoves = pgTable(
  'inventory_moves',
  {
    id: id(),
    companyId: companyId(),
    itemId: uuid('item_id').references(() => inventoryItems.id, { onDelete: 'set null' }),
    itemName: text('item_name').notNull(),
    kind: inventoryKindEnum('kind').notNull(),
    type: inventoryMoveTypeEnum('type').notNull(),
    stockDelta: quantity('stock_delta').notNull().default(0),
    counterDelta: quantity('counter_delta').notNull().default(0),
    stockAfter: quantity('stock_after').notNull(),
    counterAfter: quantity('counter_after'),
    /** Người làm đổi số: người tạo đơn, người gửi kiểm kê hoặc người sửa danh mục. */
    by: uuid('by').references(() => employees.id),
    requestId: uuid('request_id').references(() => inventoryRequests.id, { onDelete: 'set null' }),
    reportId: uuid('report_id').references(() => inventoryReports.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('inventory_moves_company_created_idx').on(t.companyId, t.createdAt),
    index('inventory_moves_item_idx').on(t.itemId, t.createdAt),
  ],
).enableRLS();

/** Sổ chốt ca: đã nhận két, đã chốt (chờ quản trị), đã xác nhận (khoá), quản trị yêu cầu sửa. */
export const cashClosingStatusEnum = pgEnum('cash_closing_status', [
  'received',
  'submitted',
  'confirmed',
  'returned',
]);

/**
 * Sổ chốt ca của két tiền ở quầy: quán một két, mỗi ngày mỗi ca một sổ. Pha chế nhận két đầu ca rồi chốt
 * cuối ca. Đầu ca hệ thống tính = tổng thực − phong bì của sổ chốt gần nhất. Tiền tính đủ đồng.
 */
export const cashClosings = pgTable(
  'cash_closings',
  {
    id: id(),
    companyId: companyId(),
    date: date('date').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id, { onDelete: 'set null' }),
    /** Tên ca chụp lại, để sổ cũ còn đọc được khi ca bị xoá. */
    shiftName: text('shift_name').notNull(),
    receiverId: uuid('receiver_id').references(() => employees.id),
    receivedAt: timestamptz('received_at').notNull(),
    /** Đầu ca theo sổ trước; NULL là chưa có sổ trước nên người nhận tự nhập. */
    openingExpected: money('opening_expected'),
    /** Đầu ca người nhận đếm được; dùng để tính tổng sổ sách của ca này. */
    opening: money('opening').notNull(),
    /** Lý do khi đầu ca đếm được khác đầu ca theo sổ trước (lệch giao ca). */
    openingNote: text('opening_note'),
    /**
     * Sổ ca trước dùng để đối chiếu lúc nhận két (đếm mù). Lệch giao ca tính lại từ sổ này mỗi lần đọc,
     * nên ca trước chốt muộn hay sửa số thì lệch tự hiện. NULL là sổ đầu tiên hoặc sổ trước khi có cột này.
     */
    previousClosingId: uuid('previous_closing_id').references((): AnyPgColumn => cashClosings.id, {
      onDelete: 'set null',
    }),
    closerId: uuid('closer_id').references(() => employees.id),
    closedAt: timestamptz('closed_at'),
    cashRevenue: money('cash_revenue'),
    transferRevenue: money('transfer_revenue'),
    expenseTotal: money('expense_total'),
    expected: money('expected'),
    counted: money('counted'),
    diff: money('diff'),
    envelope: money('envelope').notNull().default(0),
    envelopeCollectedBy: uuid('envelope_collected_by').references(() => employees.id),
    envelopeCollectedAt: timestamptz('envelope_collected_at'),
    /** Ghi chú của người chốt, bắt buộc khi lệch khác 0. */
    note: text('note'),
    /** Số ảnh phiếu POS đã chọn lúc chốt; ảnh chưa được lưu tới khi có nơi lưu. */
    photoCount: integer('photo_count').notNull().default(0),
    status: cashClosingStatusEnum('status').notNull().default('received'),
    reviewedBy: uuid('reviewed_by').references(() => employees.id),
    reviewedAt: timestamptz('reviewed_at'),
    reviewNote: text('review_note'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cash_closings_company_date_shift_unique').on(t.companyId, t.date, t.shiftId).nullsNotDistinct(),
    index('cash_closings_company_closed_idx').on(t.companyId, t.closedAt),
    check('cash_closings_envelope_range', sql`${t.envelope} >= 0`),
  ],
).enableRLS();

/**
 * Lần nhận két đếm không khớp sổ ca trước, theo người và ca. Đếm ở server để tải lại trang không được
 * thêm lượt; đủ lượt thì hiện số lệch và chỉ nhận két được với số đếm lần cuối.
 */
export const cashReceiveAttempts = pgTable(
  'cash_receive_attempts',
  {
    id: id(),
    companyId: companyId(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id, { onDelete: 'set null' }),
    amount: money('amount').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('cash_receive_attempts_employee_date_idx').on(t.employeeId, t.date)],
).enableRLS();

/** Số tờ từng mệnh giá của một sổ. Lọc công ty qua `cash_closings`. */
export const cashClosingCounts = pgTable(
  'cash_closing_counts',
  {
    closingId: uuid('closing_id')
      .notNull()
      .references(() => cashClosings.id, { onDelete: 'cascade' }),
    denomination: integer('denomination').notNull(),
    notes: integer('notes').notNull(),
  },
  (t) => [primaryKey({ columns: [t.closingId, t.denomination] })],
).enableRLS();

/** Các khoản chi lấy từ két trong ca. Lọc công ty qua `cash_closings`. */
export const cashExpenses = pgTable(
  'cash_expenses',
  {
    id: id(),
    closingId: uuid('closing_id')
      .notNull()
      .references(() => cashClosings.id, { onDelete: 'cascade' }),
    amount: money('amount').notNull(),
    reason: text('reason').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('cash_expenses_closing_idx').on(t.closingId)],
).enableRLS();

/**
 * Ảnh phiếu báo cáo POS của sổ chốt ca, file nằm ở bucket `cash-photos`. Ảnh gửi lên trước khi chốt;
 * `attached_at` có khi sổ chốt hoặc sửa chọn ảnh đó, ảnh không được chọn thì xoá. Hết hạn lưu thì cron
 * xoá file và ghi `deleted_at`, dòng giữ lại để sổ biết ảnh đã xoá theo hạn.
 */
export const cashPhotos = pgTable(
  'cash_photos',
  {
    id: id(),
    companyId: companyId(),
    closingId: uuid('closing_id')
      .notNull()
      .references(() => cashClosings.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    size: integer('size').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => employees.id),
    attachedAt: timestamptz('attached_at'),
    deletedAt: timestamptz('deleted_at'),
    createdAt: createdAt(),
  },
  (t) => [unique('cash_photos_path_unique').on(t.path), index('cash_photos_closing_idx').on(t.closingId)],
).enableRLS();

/** Quy định phạt của quán: mỗi lần vi phạm quy ra số sẹo, số tiền hoặc cả hai. */
export const penaltyRules = pgTable(
  'penalty_rules',
  {
    id: id(),
    companyId: companyId(),
    name: text('name').notNull(),
    scars: integer('scars').notNull().default(0),
    amount: money('amount').notNull().default(0),
    note: text('note'),
    /** Quy định đã có phiếu phạt thì không xoá hẳn, chỉ ẩn khỏi danh sách chọn. */
    archived: boolean('archived').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('penalty_rules_company_idx').on(t.companyId),
    check(
      'penalty_rules_value',
      sql`${t.scars} >= 0 and ${t.amount} >= 0 and (${t.scars} > 0 or ${t.amount} > 0)`,
    ),
  ],
).enableRLS();

/**
 * Một lần phạt. Tên quy định chụp lại lúc phạt; tiền chỉ ghi nhận, không tự trừ lương. Huỷ thì giữ
 * phiếu kèm lý do, không tính sẹo và tiền.
 */
export const penalties = pgTable(
  'penalties',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    ruleId: uuid('rule_id').references(() => penaltyRules.id, { onDelete: 'set null' }),
    ruleName: text('rule_name').notNull(),
    /** Ngày vi phạm; `period_key` là kỳ lương chứa ngày đó, sẹo đếm theo kỳ. */
    date: date('date').notNull(),
    periodKey: text('period_key').notNull(),
    scars: integer('scars').notNull().default(0),
    amount: money('amount').notNull().default(0),
    /** Bằng chứng, chú thích của người phạt; bắt buộc. */
    note: text('note').notNull(),
    /** Lỗi chấm công gắn với phiếu: ca và loại lỗi cùng có hoặc cùng không. */
    shiftId: uuid('shift_id').references(() => shifts.id, { onDelete: 'set null' }),
    issue: text('issue').$type<PenaltyIssue>(),
    /** Bản chụp chấm công do server ghi lúc phạt. */
    evidence: jsonb('evidence').$type<PenaltyEvidence>(),
    /** NULL khi người phạt đã bị xoá. */
    by: uuid('by').references(() => employees.id),
    createdAt: createdAt(),
    cancelledAt: timestamptz('cancelled_at'),
    cancelledBy: uuid('cancelled_by').references(() => employees.id),
    cancelReason: text('cancel_reason'),
  },
  (t) => [
    index('penalties_company_period_idx').on(t.companyId, t.periodKey),
    index('penalties_employee_period_idx').on(t.employeeId, t.periodKey),
    check(
      'penalties_value',
      sql`${t.scars} >= 0 and ${t.amount} >= 0 and (${t.scars} > 0 or ${t.amount} > 0)`,
    ),
    check('penalties_issue_kind', sql`${t.issue} in ('muon', 've_som', 'quen_vao', 'quen_ra')`),
    check('penalties_issue_evidence', sql`(${t.issue} is null) = (${t.evidence} is null)`),
    // Một lỗi chấm công chỉ một phiếu còn hiệu lực
    uniqueIndex('penalties_issue_active_unique')
      .on(t.employeeId, t.date, t.shiftId, t.issue)
      .where(sql`${t.issue} is not null and ${t.cancelledAt} is null`),
  ],
).enableRLS();

/** Lỗi chấm công quản lý đã Bỏ qua, không hiện trong gợi ý phạt nữa; Khôi phục là xoá dòng. */
export const penaltyDismissals = pgTable(
  'penalty_dismissals',
  {
    id: id(),
    companyId: companyId(),
    employeeId: employeeId(),
    date: date('date').notNull(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id, { onDelete: 'cascade' }),
    issue: text('issue').$type<PenaltyIssue>().notNull(),
    /** NULL khi người bỏ qua đã bị xoá. */
    by: uuid('by').references(() => employees.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('penalty_dismissals_issue_unique').on(t.employeeId, t.date, t.shiftId, t.issue),
    index('penalty_dismissals_company_date_idx').on(t.companyId, t.date),
  ],
).enableRLS();
