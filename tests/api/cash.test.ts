import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMPANY, api, auditCount, employeeBody, login, shiftBody, sql } from './helpers';

let admin: string;
let manager: string;
let barista: string;
let waiter: string;

type Staff = { id: string; session: string; email: string };

/** Sổ giấy mẫu: 893.000đ. */
const PAPER = {
  '200000': 1,
  '100000': 2,
  '50000': 2,
  '20000': 5,
  '10000': 26,
  '5000': 3,
  '2000': 2,
  '1000': 14,
};

const newStaff = async (positionId = barista): Promise<Staff> => {
  const body = employeeBody({ positionId, onboardDate: '2026-01-01' });
  const created = await api('POST', '/employees', { cookie: admin, body });
  expect(created.status).toBe(201);
  const { id, pin } = created.body.employee;
  return { id, email: body.email, session: await login(body.email, 'app', COMPANY, pin) };
};

/** Mỗi test một ca riêng: sổ là của cả quán theo ngày và ca. */
const newShift = async () => {
  const created = await api('POST', '/shifts', { cookie: admin, body: shiftBody() });
  expect(created.status).toBe(201);
  return created.body.shift.id as string;
};

/** VÀO CA cách đây một giờ theo ca đã chọn, không qua GPS. */
const punchIn = ({ id }: Staff, shiftId: string) =>
  sql`insert into attendance_logs (company_id, employee_id, at, type, in_zone, chosen_shift_id)
    select company_id, id, ${new Date(Date.now() - 3_600_000)}, 'in', true, ${shiftId}
    from employees where id = ${id}`;

const mine = async ({ session }: Staff) => (await api('GET', '/app/cash', { cookie: session })).body.cash;
const receive = ({ session }: Staff, body: object = {}) =>
  api('POST', '/app/cash/receive', { cookie: session, body });
const close = ({ session }: Staff, body: object = {}) =>
  api('POST', '/app/cash/close', {
    cookie: session,
    body: {
      cashRevenue: 0,
      transferRevenue: 0,
      expenses: [],
      counts: PAPER,
      envelope: 0,
      photoCount: 1,
      ...body,
    },
  });
const review = (id: string, body: object) =>
  api('POST', `/cash-closings/${id}/review`, { cookie: admin, body });
const listed = async () => (await api('GET', '/cash-closings', { cookie: admin })).body.cash;

/** Số tờ 1.000đ đúng bằng một số tiền: chốt khớp sổ, không lệch. */
const exact = (amount: number) => ({ counts: { '1000': amount / 1000 } });

/** Pha chế vào ca mới và nhận két theo số sổ trước để lại. */
const openShift = async () => {
  const staff = await newStaff();
  await punchIn(staff, await newShift());
  const { previous } = await mine(staff);
  const received = await receive(staff, previous ? {} : { opening: 893_000 });
  expect(received.status).toBe(201);
  return { staff, closing: received.body.closing };
};

beforeAll(async () => {
  admin = await login('ha@phonho.vn');
  manager = await login('minh@phonho.vn');
  const positions = (await api('GET', '/positions', { cookie: admin })).body.positions;
  barista = positions.find(({ name }: any) => name === 'Pha chế').id;
  waiter = positions.find(({ name }: any) => name === 'Phục vụ').id;
});

afterAll(async () => {
  await sql.end();
});

describe('sổ chốt ca', () => {
  it('chỉ Pha chế đang trong ca nhận, chốt được két', async () => {
    const serving = await newStaff(waiter);
    await punchIn(serving, await newShift());
    expect((await mine(serving)).canUse).toBe(false);
    expect((await receive(serving, { opening: 1_000 })).status).toBe(403);

    const offShift = await newStaff();
    expect((await mine(offShift)).shift).toBeNull();
    expect((await receive(offShift, { opening: 1_000 })).status).toBe(409);
    expect((await close(offShift)).status).toBe(409);
  });

  it('nhận két rồi chốt như sổ giấy; ca sau nhận đúng tổng thực trừ phong bì', async () => {
    const first = await newStaff();
    const shiftId = await newShift();
    await punchIn(first, shiftId);
    const received = await receive(first, { opening: 893_000, openingNote: 'Đếm lại két đầu tuần' });
    expect(received.status).toBe(201);
    // Pha chế thứ hai cùng ca: một người chốt cho cả ca
    const second = await newStaff();
    await punchIn(second, shiftId);
    expect((await receive(second, { opening: 893_000 })).status).toBe(409);

    expect((await close(first, { photoCount: 0 })).body.fields).toMatchObject({
      photoCount: 'Chụp ảnh phiếu báo cáo từ máy POS',
    });
    expect((await close(first, { envelope: 900_000 })).body.fields).toMatchObject({
      envelope: 'Tối đa 893.000đ',
    });
    const closed = await close(second, { envelope: 500_000, photoCount: 2 });
    expect(closed.status).toBe(200);
    expect(closed.body.closing).toMatchObject({
      status: 'submitted',
      closerId: second.id,
      expected: 893_000,
      counted: 893_000,
      diff: 0,
      envelope: 500_000,
      photoCount: 2,
    });

    const next = await newStaff();
    await punchIn(next, await newShift());
    const view = await mine(next);
    expect(view.previous).toEqual({
      date: closed.body.closing.date,
      shiftName: closed.body.closing.shiftName,
      closerName: expect.any(String),
      counted: 893_000,
      envelope: 500_000,
      remaining: 393_000,
    });
    // Báo lệch giao ca phải có lý do
    expect((await receive(next, { opening: 390_000 })).body.fields).toMatchObject({
      openingNote: 'Ghi lý do lệch giao ca',
    });
    const taken = await receive(next);
    expect(taken.body.closing).toMatchObject({
      openingExpected: 393_000,
      opening: 393_000,
      openingNote: null,
    });
  });

  it('lệch phải có ghi chú; sửa được trong 10 phút, quá thì khoá', async () => {
    const { staff, closing } = await openShift();
    const short = { counts: { '1000': 1 } };
    expect((await close(staff, short)).body.fields).toEqual({ note: 'Ghi lý do lệch' });
    const expenses = [{ amount: 20_000, reason: 'Mua đá' }];
    const done = await close(staff, { ...short, expenses, cashRevenue: 50_000, note: 'Chưa đếm kịp két' });
    expect(done.status).toBe(200);
    expect(done.body.closing).toMatchObject({
      expenseTotal: 20_000,
      expected: closing.opening + 30_000,
      counted: 1_000,
      diff: 1_000 - closing.opening - 30_000,
    });

    const updates = await auditCount('cash_closing.update');
    expect(
      (await close(staff, { ...short, cashRevenue: 50_000, expenses, note: 'Đếm lại vẫn thiếu' })).status,
    ).toBe(200);
    expect(await auditCount('cash_closing.update')).toBe(updates + 1);
    await sql`update cash_closings set closed_at = now() - interval '11 minutes' where id = ${closing.id}`;
    expect((await close(staff)).status).toBe(409);
  });

  it('chỉ Quản trị viên xem, xác nhận, yêu cầu sửa; người chốt sửa lại và nhận thông báo', async () => {
    const { staff, closing } = await openShift();
    expect((await close(staff, exact(closing.opening))).status).toBe(200);
    expect((await api('GET', '/cash-closings', { cookie: manager })).status).toBe(403);
    const row = (await listed()).closings.find(({ id }: any) => id === closing.id);
    expect(row).toMatchObject({
      status: 'submitted',
      counts: { 1000: closing.opening / 1000 },
      canEdit: true,
    });

    expect((await review(closing.id, { decision: 'return' })).body.fields).toMatchObject({
      note: 'Ghi rõ cần sửa gì',
    });
    expect((await review(closing.id, { decision: 'return', note: 'Thiếu ảnh phiếu POS' })).status).toBe(200);
    const [notice] =
      await sql`select title, body from notifications where employee_id = ${staff.id} and kind = 'cash'`;
    expect(notice).toMatchObject({ title: 'Sổ chốt ca cần sửa' });
    expect(notice!.body).toContain('Thiếu ảnh phiếu POS');

    const history = (await api('GET', '/app/cash/closings', { cookie: staff.session })).body.closings;
    expect(history[0]).toMatchObject({ id: closing.id, status: 'returned', isCloser: true, canEdit: true });
    const body = {
      cashRevenue: 0,
      transferRevenue: 0,
      expenses: [],
      envelope: 0,
      photoCount: 1,
      ...exact(closing.opening),
    };
    const fixed = await api('PATCH', `/app/cash/closings/${closing.id}`, { cookie: staff.session, body });
    expect(fixed.status).toBe(200);
    expect(fixed.body.closing.status).toBe('submitted');

    expect((await review(closing.id, { decision: 'confirm' })).status).toBe(200);
    expect((await review(closing.id, { decision: 'confirm' })).status).toBe(409);
    const locked = await api('PATCH', `/app/cash/closings/${closing.id}`, { cookie: staff.session, body });
    expect(locked.status).toBe(409);
    const other = await newStaff();
    expect(
      (await api('PATCH', `/app/cash/closings/${closing.id}`, { cookie: other.session, body })).status,
    ).toBe(404);
  });

  it('phong bì đang cất tới khi Quản trị viên bấm Đã thu', async () => {
    const { staff, closing } = await openShift();
    const sold = { cashRevenue: 200_000, envelope: 200_000, ...exact(closing.opening + 200_000) };
    expect((await close(staff, sold)).status).toBe(200);
    expect((await listed()).envelopes.waiting.some(({ id }: any) => id === closing.id)).toBe(true);

    const collect = (id: string) => api('POST', `/cash-closings/${id}/envelope`, { cookie: admin });
    expect((await collect(closing.id)).status).toBe(200);
    expect((await collect(closing.id)).status).toBe(409);
    const after = await listed();
    expect(after.envelopes.waiting.some(({ id }: any) => id === closing.id)).toBe(false);
    expect(after.envelopes.collected[0]).toMatchObject({ id: closing.id, amount: 200_000 });

    const { staff: plain, closing: none } = await openShift();
    expect((await close(plain, exact(none.opening))).status).toBe(200);
    expect((await collect(none.id)).status).toBe(409);
  });

  it('ca sau chỉ thấy số giao két của ca trước; xoá người chốt thì giữ sổ, bỏ tên', async () => {
    const { staff, closing } = await openShift();
    expect(
      (
        await close(staff, {
          expenses: [{ amount: 1_000, reason: 'Mua đá' }],
          cashRevenue: 1_000,
          ...exact(closing.opening),
        })
      ).status,
    ).toBe(200);
    const next = await newStaff();
    await punchIn(next, await newShift());
    const { previous } = await mine(next);
    expect(Object.keys(previous).sort()).toEqual([
      'closerName',
      'counted',
      'date',
      'envelope',
      'remaining',
      'shiftName',
    ]);

    const removed = await api('DELETE', `/employees/${staff.id}`, {
      cookie: admin,
      body: { email: staff.email },
    });
    expect(removed.status).toBe(200);
    expect(await sql`select receiver_id, closer_id from cash_closings where id = ${closing.id}`).toEqual([
      { receiver_id: null, closer_id: null },
    ]);
  });
});
