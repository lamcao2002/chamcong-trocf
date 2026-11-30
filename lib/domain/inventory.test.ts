import { describe, expect, it } from 'vitest';
import {
  bookWithPending,
  groupByKind,
  hasAtMostTwoDecimals,
  isMismatch,
  isStockKeeper,
  needsReason,
  quantityDiff,
  requestDelta,
  toCounter,
  usedAmount,
} from './inventory';

describe('so số kiểm kê', () => {
  it.each([
    [10, 10, false],
    [10, 9, true],
    [1.5, 1.5, false],
    [0.3, 0.1 + 0.2, false],
    [2, 2.01, true],
    [0, 0, false],
  ])('hiện có %s, đếm %s → lệch %s', (expected, counted, mismatch) => {
    expect(isMismatch(expected, counted)).toBe(mismatch);
  });

  it('chênh lệch âm là thiếu, dương là dư', () => {
    expect(quantityDiff(12, 10)).toBe(-2);
    expect(quantityDiff(1.5, 2.25)).toBe(0.75);
  });

  it('chỉ nhận tới 2 chữ số lẻ', () => {
    expect(hasAtMostTwoDecimals(1.25)).toBe(true);
    expect(hasAtMostTwoDecimals(0.1 + 0.2)).toBe(true);
    expect(hasAtMostTwoDecimals(1.255)).toBe(false);
  });
});

describe('nhóm theo loại', () => {
  it('vật dụng trước, nguyên liệu sau, bỏ nhóm trống, giữ thứ tự trong nhóm', () => {
    const rows = [
      { kind: 'nguyen_lieu' as const, name: 'Sữa' },
      { kind: 'vat_dung' as const, name: 'Ly' },
      { kind: 'nguyen_lieu' as const, name: 'Đường' },
    ];
    expect(groupByKind(rows).map(({ label, rows: group }) => [label, group.map(({ name }) => name)])).toEqual(
      [
        ['Vật dụng', ['Ly']],
        ['Nguyên liệu', ['Sữa', 'Đường']],
      ],
    );
    expect(groupByKind(rows.slice(1, 2))).toHaveLength(1);
  });
});

describe('kho và quầy', () => {
  it('nhận pha chế theo tên vị trí, không phân biệt hoa thường', () => {
    expect(isStockKeeper(['Phục vụ', ' pha chế '])).toBe(true);
    expect(isStockKeeper(['Phục vụ', 'Tạp vụ'])).toBe(false);
    expect(isStockKeeper([])).toBe(false);
  });

  it('quy đổi đơn vị kho ra đơn vị quầy', () => {
    expect(toCounter(2, 1000)).toBe(2000);
    expect(toCounter(0.5, 500)).toBe(250);
    expect(toCounter(1.25, 0.1)).toBe(0.13);
  });

  it('đơn kho: nhập cộng kho, lấy trừ kho và cộng quầy theo hệ số', () => {
    expect(requestDelta('nhap_kho', 6, 1000)).toEqual({ stock: 6, counter: 0 });
    expect(requestDelta('lay_tu_kho', 2, 1000)).toEqual({ stock: -2, counter: 2000 });
  });

  it('số sổ sách cộng đơn còn chờ của người kiểm', () => {
    expect(bookWithPending(450, [1000])).toBe(1450);
    expect(bookWithPending(8, [-1, 6])).toBe(13);
    expect(bookWithPending(0.1, [0.2])).toBe(0.3);
  });

  it('kiểm quầy ra lượng đã dùng, âm là dư', () => {
    expect(usedAmount(1450, 600)).toBe(850);
    expect(usedAmount(500, 520)).toBe(-20);
  });

  it('kiểm kho lệch là bắt lý do; kiểm quầy chỉ khi đếm dư', () => {
    expect(needsReason('kho', 8, 7)).toBe(true);
    expect(needsReason('kho', 8, 9)).toBe(true);
    expect(needsReason('kho', 8, 8)).toBe(false);
    expect(needsReason('quay', 1450, 600)).toBe(false);
    expect(needsReason('quay', 1450, 1450)).toBe(false);
    expect(needsReason('quay', 1450, 1500)).toBe(true);
  });
});
