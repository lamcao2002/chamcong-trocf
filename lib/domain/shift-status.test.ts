import { describe, expect, it } from 'vitest';
import { shiftStatus, type ShiftStatusInput } from './shift-status';

const row = (fields: Partial<ShiftStatusInput> = {}): ShiftStatusInput => ({
  status: 'du',
  flags: [],
  lateMin: 0,
  earlyMin: 0,
  waivedLate: false,
  waivedEarly: false,
  otProposed: 0,
  otApproved: 0,
  explanation: null,
  requests: [],
  approval: null,
  ...fields,
});

const view = (fields: Partial<ShiftStatusInput>) => {
  const { label, tone, step, issues } = shiftStatus(row(fields));
  return {
    label,
    tone,
    step,
    issues: issues.map(({ text, action, answered }) => ({ text, action, answered })),
  };
};

describe('shiftStatus', () => {
  it('ca đủ công không có tiến trình', () => {
    expect(view({})).toEqual({ label: 'Đủ công', tone: 'ok', step: null, issues: [] });
  });

  it('quên chấm chưa gửi đơn là Cần xử lý, nút gửi đơn quên chấm', () => {
    expect(view({ status: 'thieu_gio', flags: ['thieu_ra'] })).toEqual({
      label: 'Cần xử lý',
      tone: 'todo',
      step: 0,
      issues: [{ text: 'Quên chấm ra', action: 'forgot', answered: false }],
    });
  });

  it('đã gửi đơn quên chấm đang chờ thì Chờ quản lý', () => {
    const sent = view({ flags: ['thieu_ra'], requests: [{ type: 'forgot', status: 'pending' }] });
    expect(sent).toMatchObject({ label: 'Chờ quản lý', tone: 'waiting', step: 1 });
    const rejected = view({ flags: ['thieu_ra'], requests: [{ type: 'forgot', status: 'rejected' }] });
    expect(rejected).toMatchObject({ label: 'Cần xử lý', step: 0 });
  });

  it('ngoài vùng có giải trình thì Chờ quản lý', () => {
    expect(view({ status: 'ngoai_vung', flags: ['gps'] })).toMatchObject({
      label: 'Cần xử lý',
      issues: [{ text: 'Chấm ngoài vùng', action: 'explain', answered: false }],
    });
    const explained = view({ status: 'ngoai_vung', flags: ['gps'], explanation: { status: 'pending' } });
    expect(explained).toMatchObject({ label: 'Chờ quản lý', step: 1 });
  });

  it('muộn, về sớm: nút đơn muộn/sớm đúng loại; chỉ còn muộn là Muộn/về sớm', () => {
    expect(view({ status: 'muon', lateMin: 17, earlyMin: 7 })).toEqual({
      label: 'Muộn/về sớm',
      tone: 'late',
      step: 0,
      issues: [
        { text: 'Muộn 17 phút', action: 'late', answered: false },
        { text: 'Về sớm 7 phút', action: 'early', answered: false },
      ],
    });
    const lateSent = view({
      status: 'muon',
      lateMin: 17,
      requests: [{ type: 'late_early', status: 'pending', kind: 'late' }],
    });
    expect(lateSent).toMatchObject({ label: 'Chờ quản lý', step: 1 });
  });

  it('muộn đã tha thì không còn lỗi', () => {
    expect(
      view({ lateMin: 17, waivedLate: true, requests: [{ type: 'late_early', status: 'approved' }] }),
    ).toEqual({ label: 'Đã xử lý', tone: 'ok', step: 2, issues: [] });
  });

  it('lỗi cần gửi còn mở thì Cần xử lý dù muộn đã gửi đơn', () => {
    const mixed = view({
      flags: ['gps'],
      lateMin: 10,
      requests: [{ type: 'late_early', status: 'pending', kind: 'late' }],
    });
    expect(mixed).toMatchObject({ label: 'Cần xử lý', step: 0 });
  });

  it('OT chờ duyệt không cần nhân viên làm gì', () => {
    expect(view({ status: 'ot_cho', flags: ['ot_cho'], otProposed: 45 })).toEqual({
      label: 'Chờ quản lý',
      tone: 'waiting',
      step: 1,
      issues: [{ text: 'Làm thêm 45 phút, chờ quản lý duyệt OT', action: null, answered: true }],
    });
  });

  it('quản lý đã duyệt thì Đã xử lý, kể cả khi còn thiếu công', () => {
    expect(view({ status: 'nua_cong', approval: {} })).toMatchObject({ label: 'Đã xử lý', step: 2 });
    expect(view({ status: 'nua_cong' })).toMatchObject({ label: 'Thiếu công', tone: 'late', step: null });
    expect(view({ status: 'nghi_phep' })).toMatchObject({ label: 'Nghỉ phép', tone: 'info' });
  });
});
