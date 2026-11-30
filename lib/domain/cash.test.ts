import { describe, expect, it } from 'vitest';
import {
  cashDiff,
  countedTotal,
  envelopeFits,
  expectedTotal,
  photoExpiryCutoff,
  remainingCash,
} from './cash';

/** Sổ giấy mẫu: Ca 2, đầu ca 893.000, không doanh thu, không chi. */
const PAPER = { 200_000: 1, 100_000: 2, 50_000: 2, 20_000: 5, 10_000: 26, 5_000: 3, 2_000: 2, 1_000: 14 };

describe('sổ chốt ca', () => {
  it('tổng thực cộng mệnh giá × số tờ như sổ giấy', () => {
    expect(countedTotal(PAPER)).toBe(893_000);
    expect(countedTotal({})).toBe(0);
  });

  it('tổng sổ sách = đầu ca + doanh thu tiền mặt − chi', () => {
    expect(expectedTotal({ opening: 893_000, cashRevenue: 0, expenses: [] })).toBe(893_000);
    const expenses = [{ amount: 30_000 }, { amount: 15_000 }];
    expect(expectedTotal({ opening: 500_000, cashRevenue: 1_200_000, expenses })).toBe(1_655_000);
  });

  it('lệch âm là thiếu, dương là dư', () => {
    expect(cashDiff(893_000, 893_000)).toBe(0);
    expect(cashDiff(880_000, 893_000)).toBe(-13_000);
    expect(cashDiff(900_000, 893_000)).toBe(7_000);
  });

  it('còn lại trong két = tổng thực − phong bì; phong bì không vượt tiền đếm được', () => {
    expect(remainingCash(893_000, 500_000)).toBe(393_000);
    expect(envelopeFits(893_000, 0)).toBe(true);
    expect(envelopeFits(893_000, 893_000)).toBe(true);
    expect(envelopeFits(893_000, 900_000)).toBe(false);
    expect(envelopeFits(893_000, -1)).toBe(false);
  });

  it('ảnh quá hạn lưu sau 3 tháng tính từ lúc chốt', () => {
    expect(photoExpiryCutoff(new Date('2026-11-30T10:00:00Z')).toISOString()).toBe(
      '2026-08-30T10:00:00.000Z',
    );
    expect(photoExpiryCutoff(new Date('2026-02-15T00:00:00Z')).toISOString()).toBe(
      '2025-11-15T00:00:00.000Z',
    );
  });
});
