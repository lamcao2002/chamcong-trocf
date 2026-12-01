import { describe, expect, it } from 'vitest';
import {
  earlyIfOutAt,
  isBreakInsideShift,
  isOvernight,
  lateIfInAt,
  nearestShift,
  shiftPhase,
  shiftSpanAround,
  shiftWorkLabel,
  shiftWorkMinutes,
} from './shift';

const CA1 = { startTime: '06:00', endTime: '14:00', breakStart: '10:00', breakEnd: '10:30' };

describe('isOvernight', () => {
  it('tự nhận khi giờ ra nhỏ hơn giờ vào', () => {
    expect(isOvernight('22:00', '06:00')).toBe(true);
    expect(isOvernight('06:00', '14:00')).toBe(false);
  });
});

describe('shiftWorkLabel', () => {
  it('ghi rõ đã trừ nghỉ', () => {
    expect(shiftWorkLabel(CA1)).toBe('Làm 7 giờ 30 phút (đã trừ nghỉ)');
  });

  it('ca không nghỉ, tròn giờ', () => {
    expect(shiftWorkLabel({ startTime: '17:00', endTime: '22:00' })).toBe('Làm 5 giờ');
  });

  it('ca qua đêm', () => {
    expect(shiftWorkLabel({ startTime: '22:00', endTime: '06:00' })).toBe('Làm 8 giờ');
    expect(
      shiftWorkMinutes({ startTime: '22:00', endTime: '06:00', breakStart: '01:00', breakEnd: '01:30' }),
    ).toBe(450);
  });

  it('dưới một giờ', () => {
    expect(shiftWorkLabel({ startTime: '06:00', endTime: '06:45' })).toBe('Làm 45 phút');
  });
});

describe('isBreakInsideShift', () => {
  it('nhận giờ nghỉ trong ca, kể cả qua đêm', () => {
    expect(isBreakInsideShift(CA1)).toBe(true);
    expect(
      isBreakInsideShift({ startTime: '22:00', endTime: '06:00', breakStart: '23:30', breakEnd: '00:30' }),
    ).toBe(true);
  });

  it('từ chối giờ nghỉ ngoài ca hoặc ngược', () => {
    expect(isBreakInsideShift({ ...CA1, breakStart: '15:00', breakEnd: '15:30' })).toBe(false);
    expect(isBreakInsideShift({ ...CA1, breakStart: '11:00', breakEnd: '10:00' })).toBe(false);
  });
});

describe('nearestShift', () => {
  const SANG = { id: 'SANG', startTime: '06:00', endTime: '12:00' };
  const CHIEU = { id: 'CHIEU', startTime: '12:00', endTime: '17:00' };
  const TOI = { id: 'TOI', startTime: '17:00', endTime: '22:00' };
  const pick = (list: (typeof SANG)[], now: string) => nearestShift(list, now)?.id ?? null;

  it('chọn ca đang diễn ra', () => {
    expect(pick([SANG, TOI], '08:39')).toBe('SANG');
    expect(pick([SANG, TOI], '19:00')).toBe('TOI');
  });

  it('giữa hai ca thì lấy ca gần hơn: ca sắp tới hoặc ca vừa hết', () => {
    expect(pick([SANG, TOI], '16:30')).toBe('TOI');
    expect(pick([SANG, TOI], '12:30')).toBe('SANG');
    expect(pick([SANG, TOI], '05:40')).toBe('SANG');
  });

  it('đúng giờ giao ca thì ca sắp bắt đầu thắng', () => {
    expect(pick([SANG, TOI], '17:00')).toBe('TOI');
    expect(pick([CHIEU, TOI], '17:00')).toBe('TOI');
    expect(pick([SANG, CHIEU], '12:00')).toBe('CHIEU');
  });

  it('ca qua đêm tính tới giờ ra', () => {
    expect(pick([SANG, { id: 'DEM', startTime: '22:00', endTime: '06:00' }], '23:30')).toBe('DEM');
  });

  it('danh sách rỗng trả null', () => {
    expect(pick([], '08:00')).toBeNull();
  });
});

describe('shiftPhase', () => {
  const SANG = { startTime: '06:00', endTime: '12:00' };

  it('chưa tới, đang diễn ra, đã qua', () => {
    expect(shiftPhase(SANG, '05:59')).toBe('upcoming');
    expect(shiftPhase(SANG, '06:00')).toBe('current');
    expect(shiftPhase(SANG, '11:59')).toBe('current');
    expect(shiftPhase(SANG, '12:00')).toBe('past');
  });

  it('ca qua đêm đang diễn ra tới hết ngày', () => {
    expect(shiftPhase({ startTime: '22:00', endTime: '06:00' }, '23:30')).toBe('current');
    expect(shiftPhase({ startTime: '22:00', endTime: '06:00' }, '10:00')).toBe('upcoming');
  });
});

describe('shiftSpanAround', () => {
  const iso = ({ startAt, endAt }: { startAt: Date; endAt: Date }) => [
    startAt.toISOString(),
    endAt.toISOString(),
  ];

  it('ca trong ngày, kể cả vào sớm trước giờ ca', () => {
    const span = shiftSpanAround({ startTime: '06:00', endTime: '12:00' }, new Date('2026-11-30T22:50:00Z'));
    expect(iso(span)).toEqual(['2026-11-30T23:00:00.000Z', '2026-12-01T05:00:00.000Z']);
  });

  it('vào ca qua đêm trước hoặc sau nửa đêm đều ra cùng một ca', () => {
    const DEM = { startTime: '22:00', endTime: '06:00' };
    const before = shiftSpanAround(DEM, new Date('2026-11-30T15:05:00Z')); // 22:05 ngày 30/11
    const after = shiftSpanAround(DEM, new Date('2026-11-30T17:30:00Z')); // 00:30 ngày 01/12
    expect(iso(before)).toEqual(['2026-11-30T15:00:00.000Z', '2026-11-30T23:00:00.000Z']);
    expect(iso(after)).toEqual(iso(before));
  });
});

describe('lateIfInAt', () => {
  const SANG = { startTime: '06:00', endTime: '12:00', graceMin: 5, lateCheck: true };

  it('trong phút cho phép thì không muộn', () => {
    expect(lateIfInAt(SANG, '06:05', 'toan_bo')).toBe(0);
  });

  it('toan_bo tính từ giờ vào ca, phan_vuot chỉ tính phần vượt', () => {
    expect(lateIfInAt(SANG, '10:21', 'toan_bo')).toBe(261);
    expect(lateIfInAt(SANG, '10:21', 'phan_vuot')).toBe(256);
  });

  it('về sớm tính tới giờ ra, cùng luật phút cho phép', () => {
    const end = new Date('2026-12-01T05:00:00Z'); // 12:00 giờ Việt Nam
    expect(earlyIfOutAt(SANG, end, new Date('2026-12-01T03:54:00Z'), 'toan_bo')).toBe(66);
    expect(earlyIfOutAt(SANG, end, new Date('2026-12-01T03:54:00Z'), 'phan_vuot')).toBe(61);
    expect(earlyIfOutAt(SANG, end, new Date('2026-12-01T04:57:00Z'), 'toan_bo')).toBe(0);
    expect(earlyIfOutAt(SANG, end, new Date('2026-12-01T05:30:00Z'), 'toan_bo')).toBe(0);
  });

  it('ca chưa tới, đã qua hoặc không tính muộn thì 0', () => {
    expect(lateIfInAt(SANG, '05:30', 'toan_bo')).toBe(0);
    expect(lateIfInAt(SANG, '13:00', 'toan_bo')).toBe(0);
    expect(lateIfInAt({ ...SANG, lateCheck: false }, '10:21', 'toan_bo')).toBe(0);
  });
});
