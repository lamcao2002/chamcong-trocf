import { z } from 'zod';
import {
  hasAtMostTwoDecimals,
  MAX_QUANTITY,
  needsReason,
  type InventoryLocation,
} from '@/lib/domain/inventory';
import { isoDate, optionalText, requiredText, uuid, uuidList } from './common';

const quantity = z.number().min(0).max(MAX_QUANTITY).refine(hasAtMostTwoDecimals, 'Tối đa 2 chữ số lẻ');
const positiveQuantity = z
  .number()
  .positive('Lớn hơn 0')
  .max(MAX_QUANTITY)
  .refine(hasAtMostTwoDecimals, 'Tối đa 2 chữ số lẻ');

export const inventoryKind = z.enum(['vat_dung', 'nguyen_lieu']);
export const inventoryLocation = z.enum(['kho', 'quay']);

/**
 * Một món trong danh mục của quán. Nguyên liệu có thêm số ở quầy: đơn vị quầy và hệ số để trống thì
 * service lấy đơn vị kho và hệ số 1. Vật dụng bỏ qua các trường quầy.
 */
export const inventoryItemSchema = z.object({
  kind: inventoryKind,
  name: requiredText(80),
  unit: requiredText(20),
  quantity,
  counterUnit: optionalText(20).optional(),
  perUnit: positiveQuantity.nullable().optional(),
  counterQuantity: quantity.optional(),
  note: optionalText(200),
});

/** Phiếu kiểm kê: thứ tự `itemIds` là thứ tự nhân viên đếm. */
export const inventorySheetSchema = z.object({
  name: requiredText(80),
  positionIds: uuidList.refine((ids) => ids.length > 0, 'Chọn ít nhất một vị trí'),
  itemIds: uuidList.refine((ids) => ids.length > 0, 'Thêm ít nhất một món'),
});

const countedLine = { counted: quantity, note: optionalText(200) };

/** Nhân viên gửi số đếm của mọi món trong phiếu; lý do lệch kiểm ở service vì cần số hiện có. */
export const inventoryReportSchema = z.object({
  sheetId: uuid,
  /** Báo cáo trước khi có kho, quầy không gửi trường này: là kiểm kho. */
  location: inventoryLocation.default('kho'),
  lines: z.array(z.object({ itemId: uuid, ...countedLine })).min(1),
});

/** Sửa trong 10 phút: sửa số đếm và lý do theo từng dòng đã gửi. */
export const inventoryReportEditSchema = z.object({
  lines: z.array(z.object({ id: uuid, ...countedLine })).min(1),
});

/** Đơn kho của nguyên liệu: số lượng theo đơn vị kho, mỗi món một dòng. */
export const inventoryRequestSchema = z.object({
  type: z.enum(['nhap_kho', 'lay_tu_kho']),
  note: optionalText(200),
  lines: z
    .array(z.object({ itemId: uuid, quantity: positiveQuantity }))
    .min(1, 'Thêm ít nhất một món')
    .refine(
      (lines) => new Set(lines.map(({ itemId }) => itemId)).size === lines.length,
      'Mỗi món chỉ một dòng',
    ),
});

/** Bộ lọc lịch sử biến động; giá trị sai coi như không lọc. */
export const inventoryMovesQuerySchema = z.object({
  itemId: uuid.optional().catch(undefined),
  type: z
    .enum(['nhap_kho', 'lay_tu_kho', 'kiem_kho', 'kiem_quay', 'sua_danh_muc'])
    .optional()
    .catch(undefined),
  from: isoDate.optional().catch(undefined),
  to: isoDate.optional().catch(undefined),
});

/**
 * Lỗi theo dòng: dòng cần giải thích mà chưa ghi lý do. Kiểm kho là số lệch, kiểm quầy là đếm dư. Dùng ở
 * service, và ở form để báo trước khi gửi.
 */
export function missingReasons(
  lines: readonly { expected: number; counted: number; note: string | null }[],
  location: InventoryLocation = 'kho',
): Record<string, string> {
  const fields: Record<string, string> = {};
  lines.forEach(({ expected, counted, note }, index) => {
    if (needsReason(location, expected, counted) && !note?.trim()) {
      fields[`lines.${index}.note`] = location === 'kho' ? 'Ghi lý do lệch' : 'Ghi lý do đếm dư';
    }
  });
  return fields;
}

export type InventoryKind = z.infer<typeof inventoryKind>;
export type InventoryItemInput = z.infer<typeof inventoryItemSchema>;
export type InventorySheetInput = z.infer<typeof inventorySheetSchema>;
export type InventoryReportInput = z.infer<typeof inventoryReportSchema>;
export type InventoryReportEditInput = z.infer<typeof inventoryReportEditSchema>;
export type InventoryRequestInput = z.infer<typeof inventoryRequestSchema>;
export type InventoryMovesQuery = z.infer<typeof inventoryMovesQuerySchema>;
