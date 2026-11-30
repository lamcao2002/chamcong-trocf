import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE_URL, COMPANY, api, auditCount, employeeBody, login, shiftBody, sql } from './helpers';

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

/** Ảnh JPEG giả: server chỉ nhận diện theo byte đầu. */
const jpeg = (fill = 1) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array<number>(200).fill(fill)]);

/** Gửi ảnh phiếu POS: không có `closingId` là sổ của ca đang làm. */
const upload = async ({ session }: Staff, closingId?: string, bytes: Uint8Array = jpeg()) => {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'phieu.jpg');
  if (closingId) form.append('closingId', closingId);
  const response = await fetch(`${BASE_URL}/api/v1/app/cash/photos`, {
    method: 'POST',
    headers: { cookie: session },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
};
const photoId = async (staff: Staff, closingId?: string) => {
  const sent = await upload(staff, closingId);
  expect(sent.status).toBe(201);
  return sent.body.photo.id as string;
};

const mine = async ({ session }: Staff) => (await api('GET', '/app/cash', { cookie: session })).body.cash;
const receive = ({ session }: Staff, body: object = {}) =>
  api('POST', '/app/cash/receive', { cookie: session, body });
/** Chốt két; không truyền `photoIds` thì gửi một ảnh trước (gửi không được thì dùng id lạ). */
const close = async (staff: Staff, body: object = {}) => {
  let photoIds: string[] | undefined;
  if (!('photoIds' in body)) {
    const sent = await upload(staff);
    photoIds = [sent.status === 201 ? sent.body.photo.id : randomUUID()];
  }
  return api('POST', '/app/cash/close', {
    cookie: staff.session,
    body: {
      cashRevenue: 0,
      transferRevenue: 0,
      expenses: [],
      counts: PAPER,
      envelope: 0,
      photoIds,
      ...body,
    },
  });
};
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

    expect((await close(first, { photoIds: [] })).body.fields).toMatchObject({
      photoIds: 'Chụp ảnh phiếu báo cáo từ máy POS',
    });
    expect((await close(first, { envelope: 900_000 })).body.fields).toMatchObject({
      envelope: 'Tối đa 893.000đ',
    });
    const photoIds = [await photoId(second), await photoId(second)];
    const closed = await close(second, { envelope: 500_000, photoIds });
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
      photoIds: [await photoId(staff, closing.id)],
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

  it('ảnh phiếu POS: chỉ nhận ảnh, lưu kèm sổ, Quản trị viên và người chốt xem bằng link có hạn', async () => {
    const receiver = await newStaff();
    const shiftId = await newShift();
    await punchIn(receiver, shiftId);
    const { previous } = await mine(receiver);
    const received = await receive(receiver, previous ? {} : { opening: 893_000 });
    const closing = received.body.closing;
    const closer = await newStaff();
    await punchIn(closer, shiftId);

    const text = await upload(closer, undefined, new TextEncoder().encode('<svg onload="x">'));
    expect(text.status).toBe(400);
    expect(text.body.fields).toEqual({ photoIds: 'Chỉ nhận ảnh JPEG, PNG hoặc WebP' });
    const huge = await upload(closer, undefined, new Uint8Array(2_000_001).fill(0xff));
    expect(huge.body.fields).toEqual({ photoIds: 'Ảnh quá lớn, chụp lại' });
    // Sổ của người khác, hay sổ chưa từng chốt theo id: không thấy
    expect((await upload(closer, closing.id)).status).toBe(404);

    const uploads = await auditCount('cash_photo.upload');
    const [keep, drop] = [await photoId(closer), await photoId(closer)];
    expect(await auditCount('cash_photo.upload')).toBe(uploads + 2);
    const other = await openShift();
    const foreign = await photoId(other.staff);
    expect(
      (await close(closer, { ...exact(closing.opening), photoIds: [keep, foreign] })).body.fields,
    ).toEqual({
      photoIds: 'Ảnh không còn trên hệ thống, chụp lại',
    });
    expect((await close(closer, { ...exact(closing.opening), photoIds: [keep, drop] })).status).toBe(200);

    const row = (await listed()).closings.find(({ id }: any) => id === closing.id);
    expect(row).toMatchObject({ photoCount: 2, photosExpired: false });
    expect(row.photos.map(({ id }: any) => id)).toEqual([keep, drop]);
    const image = await fetch(`${BASE_URL}${row.photos[0].url}`);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(jpeg());
    const forged = row.photos[0].url.replace(/s=[^&]+/, 's=sai');
    expect((await fetch(`${BASE_URL}${forged}`)).status).toBe(404);

    // Người nhận két không chốt: thấy sổ nhưng không thấy ảnh
    const history = (await api('GET', '/app/cash/closings', { cookie: receiver.session })).body.closings;
    expect(history.find(({ id }: any) => id === closing.id)).toMatchObject({ isCloser: false, photos: null });

    // Sửa trong 10 phút, bỏ một ảnh: ảnh bỏ ra bị xoá cả file
    const dropUrl = row.photos[1].url;
    expect((await close(closer, { ...exact(closing.opening), photoIds: [keep] })).status).toBe(200);
    expect((await fetch(`${BASE_URL}${dropUrl}`)).status).toBe(404);
    const [dropped] = await sql`select attached_at, deleted_at from cash_photos where id = ${drop}`;
    expect(dropped).toMatchObject({ attached_at: null, deleted_at: expect.any(Date) });
    const mineNow = await mine(closer);
    expect(mineNow.closing.photos.map(({ id }: any) => id)).toEqual([keep]);
  });

  it('cron xoá ảnh sổ chốt quá 3 tháng và ảnh gửi lên không dùng sau một ngày', async () => {
    const { staff, closing } = await openShift();
    const kept = await photoId(staff);
    expect((await close(staff, { ...exact(closing.opening), photoIds: [kept] })).status).toBe(200);
    const url = (await mine(staff)).closing.photos[0].url;
    const next = await openShift();
    const orphan = await photoId(next.staff);

    await sql`update cash_closings set closed_at = now() - interval '3 months 1 day' where id = ${closing.id}`;
    await sql`update cash_photos set created_at = now() - interval '25 hours' where id = ${orphan}`;
    const expired = await auditCount('cash_photo.expire');
    const response = await fetch(`${BASE_URL}/api/internal/recompute`, {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ''}` },
    });
    expect(response.status).toBe(200);
    expect((await response.json()).photos).toBeGreaterThanOrEqual(2);
    expect(await auditCount('cash_photo.expire')).toBeGreaterThan(expired);

    expect((await fetch(`${BASE_URL}${url}`)).status).toBe(404);
    const deleted =
      await sql`select id from cash_photos where id in (${kept}, ${orphan}) and deleted_at is not null`;
    expect(deleted).toHaveLength(2);
    const row = (await listed()).closings.find(({ id }: any) => id === closing.id);
    expect(row).toMatchObject({ photos: [], photosExpired: true, photoCount: 1 });
  });
});
