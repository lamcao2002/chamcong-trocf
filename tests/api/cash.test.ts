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

/** Tiền ca trước để lại theo sổ nhận két gần nhất; null khi chưa có sổ hoặc sổ đó chưa chốt. */
const handover = async () => {
  const [row] = await sql`select counted, envelope from cash_closings
    where company_id = (select id from companies where code = ${COMPANY})
    order by received_at desc limit 1`;
  return row && row.counted !== null ? Number(row.counted) - Number(row.envelope) : null;
};

/** Pha chế vào ca mới và nhận két, đếm đúng số ca trước để lại. */
const openShift = async () => {
  const staff = await newStaff();
  await punchIn(staff, await newShift());
  const received = await receive(staff, { opening: (await handover()) ?? 893_000 });
  expect(received.status).toBe(201);
  return { staff, closing: received.body.closing };
};

/** Sổ như trang Quản trị viên thấy. */
const row = async (id: string) => (await listed()).closings.find((closing: any) => closing.id === id);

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

  it('nhận két rồi chốt như sổ giấy; ca sau đếm mù, khớp tổng thực trừ phong bì thì nhận luôn', async () => {
    const first = await newStaff();
    const shiftId = await newShift();
    await punchIn(first, shiftId);
    expect((await receive(first, {})).body.fields).toMatchObject({ opening: 'Nhập tổng số tiền đếm được' });
    const received = await receive(first, { opening: (await handover()) ?? 893_000 });
    expect(received.status).toBe(201);
    expect(received.body.outcome).toBe('received');
    // Pha chế thứ hai cùng ca: một người chốt cho cả ca
    const second = await newStaff();
    await punchIn(second, shiftId);
    expect((await receive(second, { opening: 893_000 })).status).toBe(409);
    // Ca trước có thể chưa chốt: đổi đầu ca về sổ giấy cho test số tiền
    await sql`update cash_closings set opening = 893000 where id = ${received.body.closing.id}`;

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

    // Ca sau không thấy số ca trước để lại
    const next = await newStaff();
    await punchIn(next, await newShift());
    const view = await mine(next);
    expect(view.previous).toEqual({
      date: closed.body.closing.date,
      shiftName: closed.body.closing.shiftName,
      closerName: expect.any(String),
      closed: true,
    });
    expect(view.receive).toEqual({ attemptsLeft: 2, mismatch: null });
    const taken = await receive(next, { opening: 393_000 });
    expect(taken.status).toBe(201);
    expect(taken.body.closing).toMatchObject({
      previousClosingId: received.body.closing.id,
      openingExpected: 393_000,
      opening: 393_000,
      openingNote: null,
    });
    expect(await row(taken.body.closing.id)).toMatchObject({ openingCheck: 'match', openingDiff: 0 });
  });

  it('đếm lệch: lần đầu chỉ bảo đếm lại, đủ lượt mới hiện số lệch, nhận với số lần cuối kèm lý do', async () => {
    const { staff: before, closing: prev } = await openShift();
    // Sổ trước để lại 393.000đ: đầu ca và đếm cùng là sổ giấy 893.000đ, phong bì 500.000đ
    await sql`update cash_closings set opening = 893000 where id = ${prev.id}`;
    expect((await close(before, { envelope: 500_000 })).status).toBe(200);

    const staff = await newStaff();
    await punchIn(staff, await newShift());
    const attempts = await auditCount('cash_closing.receive_mismatch');
    const once = await receive(staff, { opening: 390_000 });
    expect(once.status).toBe(200);
    expect(once.body).toMatchObject({ outcome: 'recount', attemptsLeft: 1 });
    expect(once.body).not.toHaveProperty('diff');
    expect((await mine(staff)).receive).toEqual({ attemptsLeft: 1, mismatch: null });

    const twice = await receive(staff, { opening: 380_000 });
    expect(twice.body).toMatchObject({ outcome: 'mismatch', counted: 380_000, diff: -13_000 });
    expect(await auditCount('cash_closing.receive_mismatch')).toBe(attempts + 2);
    // Đã biết lệch thì không nhập số khác được nữa, kể cả số đúng
    expect((await receive(staff, { opening: 393_000 })).body).toMatchObject({ outcome: 'mismatch' });
    expect((await mine(staff)).receive.mismatch).toEqual({ counted: 380_000, diff: -13_000 });
    expect((await receive(staff, { acceptMismatch: true })).body.fields).toMatchObject({
      openingNote: 'Ghi lý do lệch giao ca',
    });

    const noticesBefore =
      await sql`select count(*)::int as n from notifications where title = 'Lệch giao ca'`;
    const taken = await receive(staff, {
      acceptMismatch: true,
      opening: 393_000,
      openingNote: 'Thiếu tờ 10k',
    });
    expect(taken.status).toBe(201);
    expect(taken.body.closing).toMatchObject({ opening: 380_000, openingNote: 'Thiếu tờ 10k' });
    expect(await row(taken.body.closing.id)).toMatchObject({
      openingCheck: 'mismatch',
      openingExpected: 393_000,
      openingDiff: -13_000,
    });
    // Quản trị viên và người chốt ca trước được báo
    const [notice] = await sql`select body from notifications
      where employee_id = ${before.id} and title = 'Lệch giao ca'`;
    expect(notice!.body).toContain('thiếu 13.000đ');
    const [after] = await sql`select count(*)::int as n from notifications where title = 'Lệch giao ca'`;
    expect(after!.n).toBeGreaterThan(noticesBefore[0]!.n + 1);
  });

  it('ca trước chưa chốt: vẫn nhận két, chốt muộn lệch thì sổ ca sau tự hiện lệch và báo Quản trị viên', async () => {
    const { staff: late, closing: open } = await openShift();
    const staff = await newStaff();
    await punchIn(staff, await newShift());
    expect((await mine(staff)).previous).toMatchObject({ closed: false });
    const taken = await receive(staff, { opening: 100_000 });
    expect(taken.body.outcome).toBe('received');
    expect(await row(taken.body.closing.id)).toMatchObject({ openingCheck: 'pending', openingDiff: null });

    const notices = async () =>
      (await sql`select count(*)::int as n from notifications where title = 'Lệch giao ca'`)[0]!.n;
    const before = await notices();
    expect((await close(late, exact(open.opening))).status).toBe(200);
    expect(await row(taken.body.closing.id)).toMatchObject({
      openingCheck: 'mismatch',
      openingDiff: 100_000 - open.opening,
    });
    expect(await notices()).toBeGreaterThan(before);
  });

  it('huỷ nhận két: chỉ người nhận, khi chưa chốt và trong 10 phút', async () => {
    const shiftId = await newShift();
    const staff = await newStaff();
    await punchIn(staff, shiftId);
    const taken = await receive(staff, { opening: (await handover()) ?? 893_000 });
    expect((await mine(staff)).closing).toMatchObject({ canCancel: true });
    const other = await newStaff();
    await punchIn(other, shiftId);
    const cancel = ({ session }: Staff) => api('DELETE', '/app/cash/receive', { cookie: session });
    expect((await mine(other)).closing).toMatchObject({ canCancel: false });
    expect((await cancel(other)).status).toBe(403);

    expect((await cancel(staff)).status).toBe(200);
    expect(await sql`select id from cash_closings where id = ${taken.body.closing.id}`).toHaveLength(0);
    expect((await mine(staff)).closing).toBeNull();

    const again = await receive(staff, { opening: (await handover()) ?? 893_000 });
    expect(again.status).toBe(201);
    await sql`update cash_closings set received_at = now() - interval '11 minutes' where id = ${again.body.closing.id}`;
    expect((await cancel(staff)).status).toBe(409);
  });

  it('sổ khớp cả đầu ca lẫn cuối ca tự xác nhận khi hết hạn sửa; sổ lệch vẫn chờ Quản trị viên', async () => {
    const first = await openShift();
    expect((await close(first.staff, exact(first.closing.opening))).status).toBe(200);
    const { staff, closing } = await openShift();
    expect((await close(staff, exact(closing.opening))).status).toBe(200);
    expect(await row(closing.id)).toMatchObject({ status: 'submitted', autoConfirmed: false });
    await sql`update cash_closings set closed_at = now() - interval '11 minutes' where id = ${closing.id}`;
    expect(await row(closing.id)).toMatchObject({
      status: 'confirmed',
      autoConfirmed: true,
      openingCheck: 'match',
    });
    expect((await review(closing.id, { decision: 'confirm' })).status).toBe(409);

    const off = await openShift();
    expect(
      (await close(off.staff, { ...exact(off.closing.opening + 1_000), note: 'Dư tiền lẻ' })).status,
    ).toBe(200);
    await sql`update cash_closings set closed_at = now() - interval '11 minutes' where id = ${off.closing.id}`;
    expect(await row(off.closing.id)).toMatchObject({ status: 'submitted', autoConfirmed: false });
    expect((await review(off.closing.id, { decision: 'confirm' })).status).toBe(200);
  });

  it('Quản trị viên sửa đầu ca nhập nhầm, phải ghi lý do; sổ đã chốt tính lại lệch', async () => {
    const { staff, closing } = await openShift();
    expect((await close(staff, exact(closing.opening))).status).toBe(200);
    const fix = (cookie: string, body: object) =>
      api('PATCH', `/cash-closings/${closing.id}/opening`, { cookie, body });
    expect([401, 403]).toContain((await fix(staff.session, { opening: 1, note: 'x' })).status);
    expect((await fix(admin, { opening: closing.opening + 5_000 })).status).toBe(400);
    const updates = await auditCount('cash_closing.opening');
    expect(
      (await fix(admin, { opening: closing.opening + 5_000, note: 'Nhân viên gõ thiếu số' })).status,
    ).toBe(200);
    expect(await auditCount('cash_closing.opening')).toBe(updates + 1);
    expect(await row(closing.id)).toMatchObject({
      opening: closing.opening + 5_000,
      openingNote: 'Nhân viên gõ thiếu số',
      expected: closing.opening + 5_000,
      diff: -5_000,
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
    expect(Object.keys(previous).sort()).toEqual(['closed', 'closerName', 'date', 'shiftName']);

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
    const received = await receive(receiver, { opening: (await handover()) ?? 893_000 });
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
