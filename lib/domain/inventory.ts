/** [Đề xuất] Số lượng kiểm kê tối đa của một món, có tới 2 chữ số lẻ (vd 1,5 kg). */
export const MAX_QUANTITY = 1_000_000;

/** Số lưu numeric(12,2): làm tròn 2 chữ số lẻ trước khi so để 0,1 + 0,2 không thành lệch. */
const cents = (value: number) => Math.round(value * 100);

/** Số đếm khác số hiện có: dòng báo đỏ và nhân viên phải ghi lý do. */
export function isMismatch(expected: number, counted: number): boolean {
  return cents(expected) !== cents(counted);
}

/** Chênh lệch có dấu: âm là thiếu, dương là dư. */
export function quantityDiff(expected: number, counted: number): number {
  return (cents(counted) - cents(expected)) / 100;
}

export function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

export const INVENTORY_KIND_LABELS = { vat_dung: 'Vật dụng', nguyen_lieu: 'Nguyên liệu' } as const;

/** Nhóm theo loại, giữ thứ tự trong nhóm: phiếu đếm vật dụng trước, nguyên liệu sau. */
export function groupByKind<T extends { kind: keyof typeof INVENTORY_KIND_LABELS }>(rows: readonly T[]) {
  return (Object.keys(INVENTORY_KIND_LABELS) as (keyof typeof INVENTORY_KIND_LABELS)[])
    .map((kind) => ({
      kind,
      label: INVENTORY_KIND_LABELS[kind],
      rows: rows.filter((row) => row.kind === kind),
    }))
    .filter(({ rows: group }) => group.length > 0);
}

// ——— Kho và quầy của nguyên liệu ———

export type InventoryLocation = 'kho' | 'quay';
export type InventoryRequestType = 'nhap_kho' | 'lay_tu_kho';

export const INVENTORY_LOCATION_LABELS = { kho: 'Kho', quay: 'Quầy' } as const;
export const INVENTORY_REQUEST_LABELS = { nhap_kho: 'Nhập kho', lay_tu_kho: 'Lấy từ kho' } as const;
export const INVENTORY_MOVE_LABELS = {
  nhap_kho: 'Nhập kho',
  lay_tu_kho: 'Lấy từ kho',
  kiem_kho: 'Kiểm kho',
  kiem_quay: 'Kiểm quầy',
  sua_danh_muc: 'Sửa danh mục',
} as const;

/** [Đề xuất] Nhân viên giữ vị trí này (chính hoặc phụ) gửi được đơn kho; đổi tên vị trí thì sửa ở đây. */
export const STOCK_POSITION_NAME = 'Pha chế';

const normalized = (name: string) => name.trim().toLocaleLowerCase('vi');

export function isStockKeeper(positionNames: readonly string[]): boolean {
  return positionNames.some((name) => normalized(name) === normalized(STOCK_POSITION_NAME));
}

const round2 = (value: number) => cents(value) / 100;

/** Số đơn vị kho đổi ra đơn vị quầy: 2 hộp × 1.000 ml = 2.000 ml. */
export function toCounter(stock: number, perUnit: number): number {
  return round2(stock * perUnit);
}

/** Đơn kho đã duyệt đổi số thế nào: nhập kho cộng kho; lấy từ kho trừ kho, cộng quầy theo hệ số. */
export function requestDelta(type: InventoryRequestType, quantity: number, perUnit: number) {
  return type === 'nhap_kho'
    ? { stock: round2(quantity), counter: 0 }
    : { stock: -round2(quantity), counter: toCounter(quantity, perUnit) };
}

/**
 * Số sổ sách lúc kiểm: số đang ghi cộng đơn kho còn chờ của chính người kiểm. Đơn đó duyệt sau lúc kiểm
 * thì phần chênh lệch đã tính sẵn, không bị cộng hai lần.
 */
export function bookWithPending(book: number, pending: readonly number[]): number {
  return round2(pending.reduce((total, value) => total + value, book));
}

/** Kiểm quầy: lượng đã dùng trong ca; âm là đếm dư so với sổ sách. */
export function usedAmount(expected: number, counted: number): number {
  return quantityDiff(counted, expected);
}

/** Kiểm kho lệch là phải giải thích; kiểm quầy giảm là đã dùng, chỉ đếm dư mới phải giải thích. */
export function needsReason(location: InventoryLocation, expected: number, counted: number): boolean {
  return location === 'kho' ? isMismatch(expected, counted) : cents(counted) > cents(expected);
}
