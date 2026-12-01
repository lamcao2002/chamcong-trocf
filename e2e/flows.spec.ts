import { expect, test, type Browser, type Page } from '@playwright/test';
import { addDays } from '../lib/engine/time';
import { adminApi, adminPage, newStaff, scheduleToday, staffPage, today } from './helpers';

test('quản lý xếp ca, nhân viên chấm công, Bảng công có ngày công', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);

  const admin = await adminPage(browser);
  await admin.goto('/app/xep-ca');
  await admin
    .getByRole('button', { name: new RegExp(staff.name) })
    .first()
    .click();
  const weekday = (new Date(`${today()}T00:00:00Z`).getUTCDay() + 6) % 7;
  await admin.getByRole('dialog').locator('.ant-tag-checkable').nth(weekday).click();
  await admin.getByRole('button', { name: 'Xong' }).click();
  await admin.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(admin.getByText('Đã lưu lịch')).toBeVisible();

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await expect(phone.getByText(/Trong vùng ·/)).toBeVisible();
  await phone.getByRole('button', { name: 'VÀO CA' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toBeVisible();
  await expect(phone.getByRole('button', { name: 'RA CA' })).toBeVisible();
  await phone.getByRole('button', { name: 'RA CA' }).click();
  await expect(phone.getByText(/Đã ra ca lúc/)).toBeVisible();

  await admin.goto('/app/bang-cong');
  await admin.getByLabel('Tìm tên').fill(staff.name);
  await expect(admin.getByRole('button', { name: new RegExp(staff.name) }).first()).toBeVisible();
});

test('chưa cho phép vị trí: nút chấm vẫn bấm được, bấm thì hướng dẫn bật định vị, không ghi lần chấm', async ({
  browser,
}) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  await scheduleToday(api, staff);

  const phone = await staffPage(browser, staff, { location: false });
  await phone.goto('/m');
  const punch = phone.getByRole('button', { name: 'VÀO CA' });
  await expect(punch).toBeEnabled();
  await punch.click();
  // AntD ghi tiêu đề hai lần (một bản ẩn cho trình đọc màn hình), lấy bản trong hộp xác nhận
  await expect(
    phone.locator('.ant-modal-confirm-title', { hasText: 'Cần bật định vị để chấm công' }),
  ).toBeVisible();
  await phone.getByRole('button', { name: 'Đã hiểu' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toHaveCount(0);
  await expect(phone.getByRole('button', { name: 'VÀO CA' })).toBeEnabled();
});

test('ngày có lịch: app tự lấy ca trong lịch, chỉ mở danh sách khi bấm Đổi ca', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  await scheduleToday(api, staff);

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await expect(phone.getByText(`Ca ${staff.tag}`, { exact: true })).toBeVisible();
  await expect(phone.getByText('Theo lịch', { exact: true })).toBeVisible();
  await expect(phone.getByRole('group', { name: 'Chọn ca' })).toHaveCount(0);

  await phone.getByRole('button', { name: 'Đổi ca' }).click();
  await expect(phone.getByRole('group', { name: 'Chọn ca' })).toBeVisible();
  await expect(
    phone.getByRole('button', { name: new RegExp(`Ca ${staff.tag}`), pressed: true }),
  ).toBeVisible();
  await phone.getByRole('button', { name: 'Về ca theo lịch' }).click();
  await expect(phone.getByRole('group', { name: 'Chọn ca' })).toHaveCount(0);

  await phone.getByRole('button', { name: 'VÀO CA' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toBeVisible();
  // Dòng thời gian ghi ca vừa vào
  await expect(phone.getByRole('listitem').getByText(`Ca ${staff.tag}`, { exact: true })).toBeVisible();
});

test('duyệt hết một việc trong Hộp việc', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  await scheduleToday(api, staff);

  const phone = await staffPage(browser, staff);
  const punched = await phone.context().request.post('/api/v1/app/punch', {
    data: { type: 'in', lat: 21.1, lng: 105.9, accuracy: 10, chosenShiftId: staff.shiftId },
  });
  expect(punched.status()).toBe(201);

  const admin = await adminPage(browser);
  await admin.goto('/app');
  await admin
    .getByRole('button', { name: new RegExp(staff.name) })
    .first()
    .click();
  await admin.getByRole('button', { name: 'Duyệt vị trí', exact: true }).click();
  await expect(admin.getByText('Đã duyệt', { exact: true })).toBeVisible();
  await expect(admin.getByRole('button', { name: new RegExp(staff.name) })).toHaveCount(0);
});

test('nhân viên gửi đơn quên chấm, quản lý duyệt, app thấy trạng thái', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByText('Quên chấm').click();
  await sheet.getByLabel('Ngày').fill(today());
  await sheet.getByLabel('Ca').click();
  await phone.locator('.ant-select-item-option').first().click();
  await sheet.getByLabel('Giờ vào thực tế').fill('00:05');
  await sheet.getByLabel('Lý do').fill('Quên bấm khi vào ca');
  await sheet.getByRole('button', { name: 'Gửi đơn' }).click();
  await expect(phone.getByText('Đã gửi đơn')).toBeVisible();

  const admin = await adminPage(browser);
  await admin.goto('/app');
  await admin
    .getByRole('button', { name: new RegExp(staff.name) })
    .first()
    .click();
  await admin.getByRole('button', { name: 'Duyệt đơn' }).click();
  await expect(admin.getByText('Đã duyệt đơn')).toBeVisible();

  await phone.goto('/m#/toi');
  await expect(phone.getByText('Đơn của tôi')).toBeVisible();
  await expect(phone.getByText('Đã duyệt', { exact: true })).toBeVisible();
});

test('quản lý công bố phiếu, nhân viên xem phiếu trong app', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  await scheduleToday(api, staff);

  const phone = await staffPage(browser, staff);
  const request = phone.context().request;
  for (const type of ['in', 'out']) {
    const punched = await request.post('/api/v1/app/punch', {
      data: { type, lat: 21.02452, lng: 105.85308, accuracy: 10, chosenShiftId: staff.shiftId },
    });
    expect(punched.status()).toBe(201);
  }

  const admin = await adminPage(browser);
  await admin.goto('/app/luong');
  await admin.getByRole('button', { name: /Công bố (phiếu lương|lại)$/ }).click();
  const dialog = admin.getByRole('dialog');
  await expect(dialog.getByText(/sẽ thấy phiếu lương kỳ này/)).toBeVisible();
  await dialog.getByRole('button', { name: /^Công bố \d+ phiếu$/ }).click();
  await expect(admin.getByText(/^Đã công bố (lại )?phiếu lương$/)).toBeVisible();
  const periodCard = admin.getByRole('region', { name: 'Kỳ lương' });
  await expect(periodCard.getByText('Đã công bố', { exact: true })).toBeVisible();

  // Chọn một người rồi công bố lại riêng người đó
  await admin.getByRole('checkbox', { name: `Chọn ${staff.name}` }).check();
  await admin
    .getByRole('region', { name: 'Người đã chọn' })
    .getByRole('button', { name: /Công bố lại 1 người đã chọn$/ })
    .click();
  await admin
    .getByRole('dialog')
    .getByRole('button', { name: /^Công bố 1 phiếu$/ })
    .click();
  await expect(admin.getByText('Đã công bố phiếu lương cho 1 người')).toBeVisible();

  await phone.goto('/m#/luong');
  await expect(phone.getByRole('heading', { name: 'Phiếu lương' })).toBeVisible();
  await phone.locator('main button', { hasText: 'Công bố' }).first().click();
  const slip = phone.getByRole('dialog');
  await expect(slip.getByText('Thực lĩnh')).toBeVisible();
  await expect(slip.getByText(/bản đã công bố/)).toBeVisible();
  await slip.getByRole('button', { name: /Xem chi tiết \d+ ngày công$/ }).click();
  await expect(slip.getByRole('button', { name: /Ẩn chi tiết \d+ ngày công$/ })).toBeVisible();
  await expect(slip.getByRole('columnheader', { name: 'Ghi chú' })).toBeVisible();
  await expect(slip.getByRole('columnheader', { name: 'OT', exact: true })).toBeVisible();
  await expect(slip.getByRole('columnheader', { name: 'Ghi nhận' })).toHaveCount(0);
  await expect(slip.getByRole('columnheader', { name: 'Công', exact: true })).toHaveCount(0);
  await expect(slip.getByRole('columnheader', { name: 'Sau ca' })).toHaveCount(0);

  // Quản trị viên huỷ công bố: kỳ về Chưa công bố, nhân viên hết thấy phiếu
  await admin.getByRole('button', { name: /Huỷ công bố$/ }).click();
  await admin.locator('.ant-modal-confirm').getByRole('button', { name: 'Huỷ công bố' }).click();
  await expect(periodCard.getByText('Chưa công bố', { exact: true })).toBeVisible();
  await phone.reload();
  await expect(phone.locator('main button', { hasText: 'Công bố' })).toHaveCount(0);
});

test('thêm hàng loạt: dán danh sách, xem trước, nhân viên đăng nhập bằng PIN vừa hiện', async ({
  browser,
}) => {
  const tag = Date.now().toString(36);
  const good = `lo-${tag}@phonho.vn`;
  const admin = await adminPage(browser);
  await admin.goto('/app/nhan-su');
  await admin.getByRole('button', { name: 'Thêm hàng loạt' }).click();

  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('Danh sách nhân viên').fill(`Người Lô ${tag}\t${good}\tphuc vu\nThiếu Email, sai`);
  await expect(dialog.getByText('1 người sẵn sàng, 1 dòng bỏ qua.')).toBeVisible();
  await expect(dialog.getByText('Thiếu email hoặc email sai')).toBeVisible();
  await expect(dialog.getByText('Phục vụ')).toBeVisible();
  await dialog.getByRole('button', { name: 'Thêm 1 người' }).click();

  const result = admin.getByRole('dialog', { name: 'Đã thêm 1 người' });
  const pin = await result.locator('tbody strong').innerText();
  await result.getByRole('button', { name: 'Đã lưu PIN, đóng' }).click();
  await expect(admin.getByText(`Người Lô ${tag}`)).toBeVisible();

  const login = await (
    await adminApi()
  ).post('/api/v1/auth/app/login', {
    data: { companyCode: 'PHONHO', email: good, pin },
  });
  expect(login.status()).toBe(200);
});

/** Nhân viên chấm ngoài vùng hôm nay: một việc có đề xuất Duyệt vị trí. */
async function outOfZone(api: Awaited<ReturnType<typeof adminApi>>, browser: Browser) {
  const staff = await newStaff(api);
  await scheduleToday(api, staff);
  const phone = await staffPage(browser, staff);
  const punched = await phone.context().request.post('/api/v1/app/punch', {
    data: { type: 'in', lat: 21.1, lng: 105.9, accuracy: 10, chosenShiftId: staff.shiftId },
  });
  expect(punched.status()).toBe(201);
  return staff;
}

test('Hộp việc: tích nhiều việc rồi duyệt theo đề xuất', async ({ browser }) => {
  const api = await adminApi();
  const first = await outOfZone(api, browser);
  const second = await outOfZone(api, browser);

  const admin = await adminPage(browser);
  await admin.goto('/app');
  await admin.getByRole('checkbox', { name: new RegExp(`Chọn ${first.name}`) }).check();
  await admin.getByRole('checkbox', { name: new RegExp(`Chọn ${second.name}`) }).check();
  await admin.getByRole('button', { name: 'Duyệt theo đề xuất · 2' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Duyệt', exact: true }).click();

  await expect(admin.getByText('Đã duyệt 2 việc')).toBeVisible();
  await expect(admin.getByRole('button', { name: new RegExp(first.name) })).toHaveCount(0);
  await expect(admin.getByRole('button', { name: new RegExp(second.name) })).toHaveCount(0);
});

test('Bảng công: chọn ô cần duyệt rồi Duyệt loạt', async ({ browser }) => {
  const api = await adminApi();
  const staff = await outOfZone(api, browser);

  const admin = await adminPage(browser);
  await admin.goto('/app/bang-cong');
  await admin.getByLabel('Tìm tên').fill(staff.name);
  await admin.getByRole('button', { name: 'Duyệt loạt' }).click();
  await admin.getByRole('button', { name: 'Chọn mọi ô cần duyệt' }).click();
  await admin.getByRole('button', { name: /Duyệt 1$/ }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Duyệt', exact: true }).click();

  await expect(admin.getByText('Đã duyệt 1 việc')).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Duyệt loạt' })).toBeDisabled();
});

test('Bảng công: Kỳ lệch, Tự chọn và Theo tuần', async ({ browser }) => {
  const api = await adminApi();
  const staff = await outOfZone(api, browser);

  const admin = await adminPage(browser);
  await admin.goto(`/app/bang-cong?from=${today()}&to=${today()}`);
  await expect(admin.getByText('Đây là khoảng xem, không phải kỳ lương')).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Kỳ sau' })).toHaveCount(0);

  await admin.getByText('Theo tuần', { exact: true }).click();
  await expect(admin).toHaveURL(/view=week/);
  await admin.getByLabel('Tìm tên').fill(staff.name);
  await admin.getByRole('button', { name: new RegExp(`^${staff.name}, `) }).click();
  await expect(admin.getByRole('dialog').getByText('Lần chấm')).toBeVisible();

  await admin.goto('/app/bang-cong?start=16');
  await expect(admin.getByText('Bắt đầu từ ngày')).toBeVisible();
  await expect(admin.getByRole('link', { name: 'Kỳ này' })).toBeVisible();
});

test('Bảng công Theo tuần: Quản trị viên duyệt loạt ca Vắng, chọn cho đủ công', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  const yesterday = new Date(`${today()}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const date = yesterday.toISOString().slice(0, 10);
  await api.put('/api/v1/schedule', {
    data: { cells: [{ employeeId: staff.id, date, shiftIds: [staff.shiftId], isOff: false }] },
  });

  const admin = await adminPage(browser);
  await admin.goto(`/app/bang-cong?from=${date}&to=${date}&view=week`);
  await admin.getByLabel('Tìm tên').fill(staff.name);
  await admin.getByRole('button', { name: 'Duyệt loạt' }).click();
  await admin.getByRole('button', { name: new RegExp(`^${staff.name}, `) }).click();
  await admin.getByRole('button', { name: /Duyệt 1$/ }).click();
  const dialog = admin.getByRole('dialog');
  await expect(dialog.getByText('Có 1 ca Vắng')).toBeVisible();
  await dialog.getByLabel('Cho đủ công').check();
  await dialog.getByRole('button', { name: 'Duyệt', exact: true }).click();

  await expect(admin.getByText('Đã duyệt 1 việc')).toBeVisible();
  await expect(admin.getByText('1 công', { exact: true })).toBeVisible();
});

test('nhân viên đăng ký ca tuần sau, quản lý nhận ở kiểu Theo ca rồi công bố, chuông báo', async ({
  browser,
}) => {
  const api = await adminApi();
  const staff = await newStaff(api);

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Đăng ký ca' }).click();
  await expect(sheet.getByText('Bấm ô để chọn')).toBeVisible();
  await sheet
    .getByRole('button', { name: new RegExp(`^Ca ${staff.tag}`) })
    .first()
    .click();
  await sheet.getByLabel('Ghi chú (không bắt buộc)').fill('Thứ Hai em làm được cả ngày');
  await sheet.getByRole('button', { name: /Gửi đăng ký · 1 ca/ }).click();
  await expect(phone.getByText('Đã gửi đăng ký')).toBeVisible();

  const admin = await adminPage(browser);
  const monday = new Date(`${today()}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7));
  await admin.goto(`/app/xep-ca?week=${monday.toISOString().slice(0, 10)}`);
  await admin.getByText('Theo ca', { exact: true }).click();
  await admin.getByRole('button', { name: new RegExp(`^E${staff.tag}, .*1 đăng ký chờ nhận`) }).click();
  await admin.getByRole('dialog').getByRole('button', { name: /Nhận$/ }).click();
  await expect(admin.getByText('Đã nhận 1 đăng ký vào nháp')).toBeVisible();
  await expect(admin.getByRole('dialog').getByText(staff.name)).toBeVisible();

  // Nhận nhầm thì Huỷ nhận: ca rời nháp, đăng ký quay về chờ nhận rồi nhận lại được
  await admin
    .getByRole('dialog')
    .getByRole('button', { name: `Huỷ nhận ${staff.name}` })
    .click();
  await expect(admin.getByText('Đã huỷ nhận 1 đăng ký, quay về chờ nhận')).toBeVisible();
  await expect(admin.getByRole('dialog').getByText('Đăng ký chờ nhận (1)')).toBeVisible();
  await admin.getByRole('dialog').getByRole('button', { name: /Nhận$/ }).click();
  await expect(admin.getByRole('dialog').getByText('Đăng ký chờ nhận (1)')).toBeHidden();
  await expect(
    admin.getByRole('dialog').getByRole('button', { name: `Huỷ nhận ${staff.name}` }),
  ).toBeVisible();
  await admin.getByRole('dialog').getByRole('button', { name: 'Xong' }).click();

  await admin.getByRole('button', { name: /Công bố \(\d+\)/ }).click();
  await admin.locator('.ant-modal-confirm').getByRole('button', { name: 'Công bố' }).click();
  await expect(admin.getByText(/Đã công bố lịch của \d+ người/)).toBeVisible();

  await phone.reload();
  await phone.getByRole('button', { name: /Thông báo, 1 chưa đọc/ }).click();
  await expect(phone.getByText(/Lịch tuần .* đã công bố/)).toBeVisible();
});

test('nhân viên gửi đơn Muộn/sớm, quản lý thấy đúng nội dung trong Hộp việc', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Muộn / sớm' }).click();
  await sheet.getByLabel('Ngày').fill(today());
  await sheet.getByLabel('Số phút').fill('15');
  await sheet.getByLabel('Lý do').fill('Xe hỏng giữa đường');
  await sheet.getByRole('button', { name: 'Gửi đơn' }).click();
  await expect(phone.getByText('Đã gửi đơn')).toBeVisible();

  const admin = await adminPage(browser);
  await admin.goto('/app');
  await expect(admin.getByText('Xin đi trễ 15 phút · Cả ngày').first()).toBeVisible();
});

/** Ô ngày trên lịch tháng ở Lịch & công; ngày thuộc kỳ trước thì lùi một kỳ. */
async function openDay(phone: Page, date: string) {
  await phone.goto('/m#/lich');
  await expect(phone.getByLabel('Chú thích màu')).toBeVisible();
  const label = `Ngày ${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
  if (!(await phone.getByRole('button', { name: label }).isVisible())) {
    await phone.getByRole('button', { name: 'Kỳ trước' }).click();
  }
  await phone.getByRole('button', { name: label }).click();
}

test('thẻ ca: đi muộn thì mở sẵn đơn Muộn/sớm, gửi xong ca Chờ quản lý', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  // Ca của helper không tính muộn; bật lại để vào ca lúc này là muộn
  const updated = await api.patch(`/api/v1/shifts/${staff.shiftId}`, {
    data: {
      code: `E${staff.tag}`.slice(0, 12),
      name: `Ca ${staff.tag}`,
      startTime: '00:00',
      endTime: '23:59',
      breakStart: null,
      breakEnd: null,
      calc: 'block',
      stdHours: 8,
      minFull: 60,
      minHalf: 30,
      graceMin: 0,
      minOt: 30,
      isPart: false,
      noLateCheck: false,
    },
  });
  expect(updated.ok()).toBe(true);
  await scheduleToday(api, staff);

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'VÀO CA' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toBeVisible();

  await openDay(phone, today());
  const day = phone.locator('.ant-drawer-open');
  await expect(day.getByText('Muộn/về sớm')).toBeVisible();
  await expect(day.getByText(/⚠ Muộn \d+ phút/)).toBeVisible();
  await day.getByRole('button', { name: 'Gửi đơn muộn/sớm' }).click();

  const sheet = phone.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Muộn / sớm' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByLabel('Ngày')).toHaveValue(today());
  await expect(sheet.getByLabel('Số phút')).not.toHaveValue('');
  await sheet.getByLabel('Lý do').fill('Xe hỏng giữa đường');
  await sheet.getByRole('button', { name: 'Gửi đơn' }).click();
  await expect(phone.getByText('Đã gửi đơn')).toBeVisible();

  await openDay(phone, today());
  await expect(phone.locator('.ant-drawer-open').getByText('Chờ quản lý', { exact: true })).toBeVisible();
  await expect(phone.getByText(/Xin đi trễ/)).toBeVisible();
});

test('thẻ ca: vắng hôm qua thì giải trình, quản lý thấy nhãn Có giải trình', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  const yesterday = addDays(today(), -1);
  await api.put('/api/v1/schedule', {
    data: { cells: [{ employeeId: staff.id, date: yesterday, shiftIds: [staff.shiftId], isOff: false }] },
  });

  const phone = await staffPage(browser, staff);
  await openDay(phone, yesterday);
  const day = phone.locator('.ant-drawer-open');
  await expect(day.getByText('Cần xử lý')).toBeVisible();
  await expect(day.getByText('⚠ Vắng, không có lần chấm nào')).toBeVisible();
  await expect(day.getByRole('textbox', { name: 'Lý do giải trình' })).toHaveCount(0);
  await day.getByRole('button', { name: 'Giải trình' }).click();
  await day.getByRole('textbox', { name: 'Lý do giải trình' }).fill('Ốm đột xuất, đã nhắn quản lý');
  await day.getByRole('button', { name: 'Gửi giải trình' }).click();
  await expect(phone.getByText('Đã gửi giải trình')).toBeVisible();
  await expect(day.getByText('Chờ quản lý', { exact: true })).toBeVisible();
  await expect(day.getByText(/Đã giải trình ·/)).toBeVisible();
  await expect(day.getByRole('button', { name: 'Sửa giải trình' })).toBeVisible();

  const admin = await adminPage(browser);
  await admin.goto('/app');
  const row = admin.getByRole('button', { name: new RegExp(staff.name) }).first();
  await expect(row.getByText('Có giải trình')).toBeVisible();
});

test('gắn thiết bị: máy khác bị chặn, Nhân sự mở khoá thì máy mới chấm được', async ({ browser }) => {
  const api = await adminApi();
  await api.patch('/api/v1/company', { data: { deviceBinding: true } });
  try {
    const staff = await newStaff(api);
    await scheduleToday(api, staff);
    const data = { lat: 21.02452, lng: 105.85308, accuracy: 10, chosenShiftId: staff.shiftId };

    const first = await staffPage(browser, staff);
    expect(
      (await first.context().request.post('/api/v1/app/punch', { data: { ...data, type: 'in' } })).status(),
    ).toBe(201);

    const second = await staffPage(browser, staff);
    await second.goto('/m');
    const blocked = await second
      .context()
      .request.post('/api/v1/app/punch', { data: { ...data, type: 'out' } });
    expect(blocked.status()).toBe(403);

    const admin = await adminPage(browser);
    await admin.goto('/app/nhan-su');
    await admin.getByRole('button', { name: new RegExp(staff.name) }).click();
    await admin.getByRole('button', { name: 'Mở khoá máy' }).click();
    await admin.locator('.ant-modal-confirm').getByRole('button', { name: 'Mở khoá máy' }).click();
    await expect(admin.getByText('Đã mở khoá máy')).toBeVisible();

    const login = await second.context().request.post('/api/v1/auth/app/login', {
      data: { companyCode: 'PHONHO', email: staff.email, pin: staff.pin },
    });
    expect(login.status()).toBe(200);
    expect(
      (await second.context().request.post('/api/v1/app/punch', { data: { ...data, type: 'out' } })).status(),
    ).toBe(201);
  } finally {
    await api.patch('/api/v1/company', { data: { deviceBinding: false } });
  }
});

test('Quản trị viên xoá nhân viên sau khi gõ lại email', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);

  const admin = await adminPage(browser);
  await admin.goto('/app/nhan-su');
  await admin.getByRole('button', { name: new RegExp(staff.name) }).click();
  await admin.getByRole('button', { name: /^(delete )?Xoá$/ }).click();

  const dialog = admin.getByRole('dialog', { name: new RegExp(`Xoá hẳn ${staff.name}`) });
  await expect(dialog.getByText('Không khôi phục được')).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Xoá vĩnh viễn' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Email xác nhận').fill(staff.email);
  await confirm.click();

  await expect(admin.getByText(`Đã xoá ${staff.name}`)).toBeVisible();
  await expect(admin.getByRole('button', { name: new RegExp(staff.name) })).toHaveCount(0);
});

test('nhân viên sửa rồi xoá đơn ở tab Tôi trong 10 phút đầu', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  const phone = await staffPage(browser, staff);
  const sent = await phone.context().request.post('/api/v1/app/requests', {
    data: {
      type: 'late_early',
      kind: 'late',
      date: today(),
      minutes: 15,
      shiftId: '',
      reason: 'Xe hỏng giữa đường',
    },
  });
  expect(sent.status()).toBe(201);

  await phone.goto('/m#/toi');
  await expect(phone.getByText(/Sửa, xoá được trong \d+ phút nữa/)).toBeVisible();
  await phone.getByRole('button', { name: /Sửa$/ }).click();
  const sheet = phone.getByRole('dialog');
  await expect(sheet.getByText('Sửa đơn')).toBeVisible();
  await expect(sheet.getByLabel('Số phút')).toHaveValue('15');
  await sheet.getByLabel('Số phút').fill('20');
  await sheet.getByRole('button', { name: /Lưu đơn/ }).click();
  await expect(phone.getByText('Đã sửa đơn')).toBeVisible();
  await expect(phone.getByText(/Xin đi trễ 20 phút/)).toBeVisible();

  await phone.getByRole('button', { name: /Xoá$/ }).click();
  await phone.locator('.ant-modal-confirm').getByRole('button', { name: 'Xoá đơn' }).click();
  await expect(phone.getByText('Đã xoá đơn')).toBeVisible();
  await expect(phone.getByText('Bạn chưa gửi đơn nào.')).toBeVisible();
});

test('quản lý xem lại lịch sử đơn ở Đơn từ, duyệt ngay trong chi tiết', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  const phone = await staffPage(browser, staff);
  const sent = await phone.context().request.post('/api/v1/app/requests', {
    data: {
      type: 'late_early',
      kind: 'late',
      date: today(),
      minutes: 25,
      shiftId: '',
      reason: 'Đưa con đi học',
    },
  });
  expect(sent.status()).toBe(201);

  const admin = await adminPage(browser);
  await admin.goto('/app/don-tu');
  await admin.getByLabel('Tìm tên').fill(staff.name);
  await admin.getByRole('button', { name: new RegExp(`^${staff.name}, Muộn / sớm`) }).click();
  const drawer = admin.getByRole('dialog');
  await expect(drawer.getByText('Đưa con đi học')).toBeVisible();
  await drawer.getByRole('button', { name: /Duyệt$/ }).click();
  await expect(admin.getByText('Đã duyệt đơn')).toBeVisible();

  await admin.getByText(/^Đã duyệt \(\d+\)$/).click();
  const row = admin.getByRole('button', { name: new RegExp(`^${staff.name}, Muộn / sớm.*Đã duyệt$`) });
  await expect(row).toBeVisible();
  await expect(row.getByText(/Duyệt bởi Nguyễn Thu Hà lúc/)).toBeVisible();
});

test('nhân viên pass ca cho đồng nghiệp, người nhận đồng ý thì lịch đổi', async ({ browser }) => {
  const api = await adminApi();
  const giver = await newStaff(api);
  const taker = await newStaff(api);
  const tomorrow = new Date(Date.parse(`${today()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const monday = new Date(`${tomorrow}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  await api.put('/api/v1/schedule', {
    data: { cells: [{ employeeId: giver.id, date: tomorrow, shiftIds: [giver.shiftId], isOff: false }] },
  });
  await api.post('/api/v1/schedule/publish', { data: { week: monday.toISOString().slice(0, 10) } });

  const phone = await staffPage(browser, giver);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Pass ca' }).click();
  await sheet.getByLabel('Ca của bạn').click();
  await phone
    .locator('.ant-select-item-option')
    .filter({ hasText: `Ca ${giver.tag}` })
    .click();
  await sheet.getByLabel('Pass cho').fill(taker.name);
  await phone.locator('.ant-select-item-option').filter({ hasText: taker.name }).click();
  await sheet.getByLabel('Lý do').fill('Có việc gia đình đột xuất');
  await sheet.getByRole('button', { name: 'Gửi đơn' }).click();
  await expect(phone.getByText('Đã gửi, chờ người nhận đồng ý')).toBeVisible();

  const other = await staffPage(browser, taker);
  await other.goto('/m#/toi');
  const box = other.getByRole('region', { name: 'Pass ca gửi tới bạn' });
  await expect(box.getByText(giver.name)).toBeVisible();
  await box.getByRole('button', { name: 'Nhận ca' }).click();
  await other.locator('.ant-modal-confirm').getByRole('button', { name: 'Nhận ca' }).click();
  await expect(other.getByText('Đã nhận ca, lịch của bạn đã cập nhật')).toBeVisible();

  await phone.goto('/m#/toi');
  await expect(phone.getByText('Đã nhận', { exact: true })).toBeVisible();
});

test('quản lý thêm món vào danh mục, tạo phiếu cho Phục vụ; nhân viên mở phiếu ở Tạo đơn, đếm lệch ghi lý do, quản lý duyệt thì số đổi', async ({
  browser,
}) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  await scheduleToday(api, staff);
  const item = `Ly ${staff.tag}`;
  const sheet = `Phiếu ${staff.tag}`;

  const admin = await adminPage(browser);
  await admin.goto('/app/kiem-ke?tab=danh-muc');
  await admin.getByRole('button', { name: 'Thêm món' }).click();
  await admin.getByLabel('Tên món').fill(item);
  await admin.getByLabel('Đơn vị').fill('cái');
  await admin.getByLabel('Số lượng hiện có').fill('12');
  await admin.getByRole('button', { name: 'Lưu món' }).click();
  await expect(admin.getByText('Đã lưu món.')).toBeVisible();

  await admin.getByRole('tab', { name: /Phiếu/ }).click();
  await admin.getByRole('button', { name: 'Tạo phiếu' }).click();
  await admin.getByLabel('Tên phiếu').fill(sheet);
  await admin.getByRole('checkbox', { name: 'Phục vụ' }).check();
  await admin.getByRole('combobox', { name: 'Thêm món vào phiếu' }).fill(item);
  await admin.locator('.ant-select-item-option', { hasText: item }).click();
  await expect(admin.getByRole('button', { name: `Bỏ ${item} khỏi phiếu` })).toBeVisible();
  await admin.getByRole('button', { name: 'Lưu phiếu' }).click();
  await expect(admin.getByText('Đã lưu phiếu.')).toBeVisible();

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  // Chưa VÀO CA: ô Kiểm kê trong Tạo đơn chỉ nhắc vào ca trước
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Kiểm kê' }).click();
  await expect(phone.getByText(/Bạn cần VÀO CA trước/)).toBeVisible();
  await phone.getByRole('button', { name: 'Đóng' }).click();

  await phone.getByRole('button', { name: 'VÀO CA' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toBeVisible();
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Kiểm kê' }).click();
  // Phục vụ có thể còn phiếu của lần chạy trước: có nhiều phiếu thì chọn phiếu của test này
  const pick = phone.locator('.ant-drawer-open').getByRole('button', { name: new RegExp(sheet) });
  const title = phone.getByRole('heading', { name: sheet });
  await expect(pick.or(title)).toBeVisible();
  if (await pick.isVisible()) await pick.click();
  await expect(title).toBeVisible();
  await phone.getByLabel(`Số đếm ${item}`).fill('10');
  await expect(phone.getByText('Thiếu 2 cái')).toBeVisible();
  await phone.getByRole('button', { name: /Gửi kiểm kê · 1 món lệch/ }).click();
  await expect(phone.getByText('Ghi lý do lệch', { exact: true })).toBeVisible();
  await phone.getByLabel(`Lý do lệch ${item}`).fill('Vỡ 2 ly khi rửa');
  await phone.getByRole('button', { name: /Gửi kiểm kê/ }).click();
  await expect(phone.getByText('Đã gửi kiểm kê')).toBeVisible();
  const card = phone
    .getByRole('region', { name: 'Kiểm kê' })
    .getByRole('button', { name: new RegExp(sheet) });
  await expect(card.getByText('Chờ duyệt')).toBeVisible();
  await expect(card.getByText('1 món lệch')).toBeVisible();

  await admin.goto('/app/kiem-ke');
  await admin.getByRole('button', { name: new RegExp(staff.name) }).click();
  await expect(admin.getByRole('cell', { name: /Vỡ 2 ly khi rửa/ })).toBeVisible();
  await admin.getByRole('button', { name: 'Duyệt, cập nhật số' }).click();
  await expect(admin.getByText('Đã duyệt, số đã cập nhật')).toBeVisible();
  await admin.goto('/app/kiem-ke?tab=danh-muc');
  await expect(admin.getByRole('button', { name: `Sửa ${item}` })).toContainText('10');
});

test('pha chế lấy từ kho, quản lý duyệt; kiểm quầy ra Đã dùng; quản lý xem Lịch sử', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api, { position: 'Pha chế' });
  await scheduleToday(api, staff);
  const milk = `Sữa ${staff.tag}`;
  const sheetName = `Quầy ${staff.tag}`;
  const item = await api.post('/api/v1/inventory/items', {
    data: {
      kind: 'nguyen_lieu',
      name: milk,
      unit: 'hộp',
      quantity: 5,
      counterUnit: 'ml',
      perUnit: 1000,
      counterQuantity: 300,
      note: null,
    },
  });
  const itemId = (await item.json()).item.id as string;
  const positions = (await (await api.get('/api/v1/positions')).json()).positions;
  const barista = positions.find(({ name }: { name: string }) => name === 'Pha chế').id as string;
  await api.post('/api/v1/inventory/sheets', {
    data: { name: sheetName, positionIds: [barista], itemIds: [itemId] },
  });

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'VÀO CA' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toBeVisible();
  await phone.getByRole('button', { name: 'Tạo đơn' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Lấy từ kho' }).click();
  await sheet.getByLabel('Nguyên liệu 1').click();
  await phone.locator('.ant-select-item-option', { hasText: milk }).click();
  await sheet.getByLabel('Số lượng').fill('1');
  await expect(sheet.getByText('Quầy nhận 1000 ml')).toBeVisible();
  await sheet.getByRole('button', { name: 'Gửi đơn' }).click();
  await expect(phone.getByText('Đã gửi đơn kho, chờ quản lý duyệt')).toBeVisible();

  const admin = await adminPage(browser);
  await admin.goto('/app/kiem-ke?tab=don-kho');
  await admin.getByRole('button', { name: new RegExp(`Lấy từ kho của ${staff.name}`) }).click();
  await admin.getByRole('button', { name: 'Duyệt, cập nhật số' }).click();
  await expect(admin.getByText('Đã duyệt, số kho, quầy đã cập nhật')).toBeVisible();

  // Sổ sách quầy 300 + 1000 ml, đếm còn 500 thì đã dùng 800
  await phone.reload();
  await phone
    .getByRole('region', { name: 'Kiểm kê' })
    .getByRole('button', { name: new RegExp(`${sheetName} · Kiểm quầy`) })
    .click();
  await expect(phone.getByText('Sổ sách 1300 ml')).toBeVisible();
  await phone.getByLabel(`Số đếm ${milk}`).fill('500');
  await expect(phone.getByText('Đã dùng 800 ml')).toBeVisible();
  await phone.getByRole('button', { name: /Gửi kiểm kê$/ }).click();
  await expect(phone.getByText('Đã gửi kiểm kê')).toBeVisible();

  await admin.goto('/app/kiem-ke?tab=lich-su');
  const history = admin.getByRole('list', { name: 'Lịch sử biến động' });
  await expect(
    history
      .getByRole('listitem')
      .filter({ hasText: milk })
      .getByText('Kho -1 hộp → 4 · Quầy +1000 ml → 1300'),
  ).toBeVisible();
});

test('pha chế nhận két, chốt két kèm phong bì và ảnh POS; Quản trị viên xác nhận và thu phong bì', async ({
  browser,
}) => {
  const api = await adminApi();
  const staff = await newStaff(api, { position: 'Pha chế' });
  await scheduleToday(api, staff);

  const phone = await staffPage(browser, staff);
  await phone.goto('/m');
  await phone.getByRole('button', { name: 'VÀO CA' }).click();
  await expect(phone.getByText(/Đã vào ca lúc/)).toBeVisible();
  const card = phone.getByRole('region', { name: 'Két tiền' });
  await expect(card.getByRole('list', { name: 'Tiến trình: Chưa nhận két' })).toBeVisible();
  // Đếm mù: thẻ không hiện số ca trước để lại; test lấy số đó từ sổ gần nhất bên quản trị
  type Book = { receivedAt: string; remaining: number | null };
  const { closings } = (await (await api.get('/api/v1/cash-closings')).json()).cash as { closings: Book[] };
  const last = [...closings].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0];
  const handover = last?.remaining ?? 300_000;
  await card.getByLabel('Tổng tiền đếm được').fill(String(handover));
  await card.getByRole('button', { name: 'Nhận két' }).click();
  // Hỏi lại trước khi nhận để tránh bấm nhầm
  const confirmBox = phone.locator('.ant-modal-confirm');
  await expect(confirmBox.locator('.ant-modal-confirm-title')).toHaveText(/Nhận két với/);
  await confirmBox.getByRole('button', { name: 'Nhận két' }).click();
  await expect(card.getByRole('list', { name: 'Tiến trình: Nhận két' })).toBeVisible();

  await card.getByRole('button', { name: 'Chốt két' }).click();
  const sheet = phone.getByRole('dialog');
  await sheet.getByLabel('Doanh thu tiền mặt').fill('0');
  await sheet.getByLabel('Doanh thu chuyển khoản').fill('150000');
  await sheet.getByLabel('Số tờ 500.000').fill('1');
  await sheet.getByLabel('Phong bì').fill('100000');
  await expect(sheet.getByText('Tổng thực (đếm được)')).toBeVisible();
  await sheet.getByRole('button', { name: /Chốt két$/ }).click();
  await expect(sheet.getByText('Chụp ảnh phiếu báo cáo từ máy POS').last()).toBeVisible();
  await sheet.getByLabel('Chụp ảnh phiếu POS').setInputFiles({
    name: 'pos.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  // Ảnh được nén ngay trên máy rồi mới hiện xem trước
  await expect(sheet.getByRole('img', { name: 'Ảnh phiếu POS 1' })).toBeVisible();
  // Đếm 500.000đ khác sổ sách: phải ghi lý do
  await sheet.getByLabel('Ghi chú sổ chốt ca').fill('Thử chốt két');
  await sheet.getByRole('button', { name: /Chốt két$/ }).click();
  await expect(confirmBox.locator('.ant-modal-confirm-title')).toHaveText('Chốt két?');
  await confirmBox.getByRole('button', { name: 'Chốt két' }).click();
  await expect(phone.getByText('Đã chốt két')).toBeVisible();
  await expect(card.getByText(/Chờ Quản trị viên xác nhận/)).toBeVisible();

  const admin = await adminPage(browser);
  await admin.goto('/app/so-chot-ca');
  await admin.getByRole('button', { name: new RegExp(`Sổ Ca ${staff.tag}`) }).click();
  // Ảnh đã lưu lên hệ thống, mở được bằng link có hạn
  const photo = admin.getByRole('dialog').getByRole('img', { name: 'Ảnh phiếu POS 1' });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await admin
    .getByRole('dialog')
    .getByRole('button', { name: /Xác nhận$/ })
    .click();
  await expect(admin.getByText('Đã xác nhận sổ')).toBeVisible();

  await admin.getByRole('tab', { name: /Phong bì/ }).click();
  const envelope = admin
    .getByRole('list', { name: 'Phong bì đang cất' })
    .getByRole('listitem')
    .filter({ hasText: `Ca ${staff.tag}` });
  await envelope.getByRole('button', { name: 'Đã thu' }).click();
  await expect(admin.getByText('Đã ghi nhận thu phong bì')).toBeVisible();
});

test('Quản trị viên thêm quy định rồi phạt kèm bằng chứng; nhân viên thấy sẹo ở tab Tôi; huỷ thì gạch ngang', async ({
  browser,
}) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  const rule = `Đi trễ không báo ${staff.tag}`;

  const admin = await adminPage(browser);
  await admin.goto('/app/phat?tab=quy-dinh');
  await admin.getByRole('button', { name: 'Thêm quy định' }).click();
  const drawer = admin.locator('.ant-drawer-open');
  await drawer.getByLabel('Vi phạm').fill(rule);
  await drawer.getByLabel('Số sẹo').fill('2');
  await drawer.getByLabel('Tiền phạt').fill('20000');
  await drawer.getByRole('button', { name: 'Lưu quy định' }).click();
  await expect(admin.getByText('Đã lưu quy định.')).toBeVisible();

  await admin.getByRole('tab', { name: /Phiếu phạt/ }).click();
  await admin.getByRole('button', { name: /Phạt nhân viên$/ }).click();
  const form = admin.getByRole('dialog', { name: 'Phạt nhân viên' });
  await form.getByLabel('Nhân viên').fill(staff.name);
  await admin.locator('.ant-select-item-option', { hasText: staff.name }).click();
  await form.getByLabel('Quy định').fill(rule);
  await admin.locator('.ant-select-item-option', { hasText: rule }).click();
  await expect(form.getByLabel('Số sẹo')).toHaveValue('2');
  await form.getByRole('button', { name: 'Ghi phiếu phạt' }).click();
  await expect(form.getByText(/Ghi rõ bằng chứng/)).toBeVisible();
  await form.getByLabel('Bằng chứng / chú thích').fill('Vào ca 7:25, không nhắn trước trong nhóm');
  await form.getByRole('button', { name: 'Ghi phiếu phạt' }).click();
  await expect(admin.getByText('Đã lưu phiếu phạt.')).toBeVisible();

  const phone = await staffPage(browser, staff);
  await phone.goto('/m#/toi');
  const card = phone.getByRole('region', { name: 'Phạt' });
  await expect(card.getByText(rule)).toBeVisible();
  await expect(card.getByText('Vào ca 7:25, không nhắn trước trong nhóm', { exact: false })).toBeVisible();
  await expect(card.getByText('20.000đ').first()).toBeVisible();

  await admin.getByRole('button', { name: `Phiếu phạt ${staff.name} ${rule}` }).click();
  await admin.getByLabel('Lý do huỷ').fill('Đã báo trước qua điện thoại');
  await admin.getByRole('button', { name: 'Huỷ phạt' }).click();
  await expect(admin.getByText('Đã huỷ phiếu phạt')).toBeVisible();

  await phone.reload();
  await expect(card.getByText('Đã huỷ')).toBeVisible();
  await expect(card.getByText('Lý do huỷ: Đã báo trước qua điện thoại')).toBeVisible();
  await expect(card.getByText('0đ', { exact: true })).toBeVisible();
});

/** Nhãn mục Khác trong ô Quy định, khớp `OTHER_RULE`. */
const OTHER = 'Khác';

test('lỗi đi muộn hiện ở Phiếu phạt; phạt từ gợi ý lưu giờ chấm công làm bằng chứng', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  // Ca của test bắt đầu 00:00: bật kiểm tra muộn thì vào ca lúc nào cũng thành muộn
  const shifts = (await (await api.get('/api/v1/shifts')).json()).shifts;
  const shift = shifts.find(({ id }: { id: string }) => id === staff.shiftId);
  const patched = await api.patch(`/api/v1/shifts/${staff.shiftId}`, {
    data: { ...shift, noLateCheck: false },
  });
  expect(patched.status()).toBe(200);
  await scheduleToday(api, staff);
  const phone = await staffPage(browser, staff);
  const punched = await phone.context().request.post('/api/v1/app/punch', {
    data: { type: 'in', lat: 21.1, lng: 105.9, accuracy: 10, chosenShiftId: staff.shiftId },
  });
  expect(punched.status()).toBe(201);

  const admin = await adminPage(browser);
  await admin.goto('/app/phat');
  const issues = admin.getByRole('region', { name: 'Lỗi chấm công chưa xử lý' });
  await issues.getByRole('button', { name: new RegExp(`^Phạt ${staff.name} Muộn`) }).click();
  const form = admin.getByRole('dialog', { name: 'Phạt nhân viên' });
  await expect(form.getByRole('radio', { name: /Muộn \d+ phút/ })).toBeChecked();
  await expect(form.getByLabel('Bằng chứng / chú thích')).toHaveValue(
    /^Ca E.+ \(00:00–23:59\): Vào \d\d:\d\d/,
  );
  await form.getByLabel('Quy định').fill(OTHER);
  await admin.locator('.ant-select-item-option', { hasText: `${OTHER} (tự ghi lý do)` }).click();
  await form.getByLabel('Lý do phạt').fill('Đi muộn');
  await form.getByRole('button', { name: 'Ghi phiếu phạt' }).click();
  await expect(admin.getByText('Đã lưu phiếu phạt.')).toBeVisible();
  await expect(issues.getByRole('button', { name: new RegExp(`^Phạt ${staff.name}`) })).toHaveCount(0);

  await admin.getByRole('button', { name: `Phiếu phạt ${staff.name} ${OTHER}: Đi muộn` }).click();
  await expect(
    admin.getByRole('definition').filter({ hasText: /^Ca E.+: Vào \d\d:\d\d, Ra — · Muộn/ }),
  ).toBeVisible();

  await phone.goto('/m#/toi');
  await expect(phone.getByRole('region', { name: 'Phạt' }).getByText(/^Chấm công: Ca E/)).toBeVisible();
});

test('Bảng công Theo tuần: bấm ô, Phạt ca muộn từ drawer ngày, ô hiện Đã phạt', async ({ browser }) => {
  const api = await adminApi();
  const staff = await newStaff(api);
  const shifts = (await (await api.get('/api/v1/shifts')).json()).shifts;
  const shift = shifts.find(({ id }: { id: string }) => id === staff.shiftId);
  await api.patch(`/api/v1/shifts/${staff.shiftId}`, { data: { ...shift, noLateCheck: false } });
  await scheduleToday(api, staff);
  const phone = await staffPage(browser, staff);
  const punched = await phone.context().request.post('/api/v1/app/punch', {
    data: { type: 'in', lat: 21.1, lng: 105.9, accuracy: 10, chosenShiftId: staff.shiftId },
  });
  expect(punched.status()).toBe(201);

  const admin = await adminPage(browser);
  await admin.goto('/app/bang-cong?view=week');
  const cell = admin.getByRole('button', { name: new RegExp(`^${staff.name}, `) });
  await cell.click();
  const day = admin.locator('.ant-drawer-open').filter({ hasText: staff.name });
  await day.getByRole('button', { name: /^Phạt / }).click();
  const form = admin.getByRole('dialog', { name: 'Phạt nhân viên' });
  await expect(form.getByRole('radio', { name: /Muộn \d+ phút/ })).toBeChecked();
  await expect(form.getByLabel('Bằng chứng / chú thích')).toHaveValue(/Muộn \d+ phút$/);
  await form.getByLabel('Quy định').fill(OTHER);
  await admin.locator('.ant-select-item-option', { hasText: `${OTHER} (tự ghi lý do)` }).click();
  await form.getByLabel('Lý do phạt').fill('Đi muộn');
  await form.getByRole('button', { name: 'Ghi phiếu phạt' }).click();
  await expect(admin.getByText('Đã lưu phiếu phạt.')).toBeVisible();
  await expect(day.getByText('Phiếu phạt ngày này')).toBeVisible();
  await expect(day.getByRole('button', { name: /Khác: Đi muộn/ })).toBeVisible();

  await admin.keyboard.press('Escape');
  await expect(cell.getByText('Đã phạt')).toBeVisible();
});
