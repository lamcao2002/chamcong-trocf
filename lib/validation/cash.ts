import { z } from 'zod';
import { DENOMINATIONS, MAX_CASH, MAX_NOTES, MAX_PHOTOS, MIN_PHOTOS } from '@/lib/domain/cash';
import { isoDate, optionalText, requiredText } from './common';

const cash = z.number().int('Nhập số tiền tròn đồng').min(0).max(MAX_CASH);

/**
 * Nhận két đầu ca, đếm mù: gửi tổng số tiền đếm được. Đếm lệch đủ lượt thì gửi `acceptMismatch` kèm lý do,
 * server nhận với số đếm lần cuối nên không gửi lại số.
 */
export const cashReceiveSchema = z
  .object({
    opening: cash.nullable().default(null),
    acceptMismatch: z.boolean().default(false),
    openingNote: optionalText(300),
  })
  .refine(({ opening, acceptMismatch }) => acceptMismatch || opening !== null, {
    message: 'Nhập tổng số tiền đếm được',
    path: ['opening'],
  })
  .refine(({ openingNote, acceptMismatch }) => !acceptMismatch || Boolean(openingNote), {
    message: 'Ghi lý do lệch giao ca',
    path: ['openingNote'],
  });

/** Quản trị viên sửa đầu ca khi nhân viên nhập nhầm; bắt buộc ghi lý do. */
export const cashOpeningSchema = z.object({
  opening: cash,
  note: requiredText(300),
});

/** Chốt két cuối ca; lệch khác 0 phải có ghi chú, kiểm ở service vì cần đầu ca. */
export const cashCloseSchema = z.object({
  cashRevenue: cash,
  transferRevenue: cash,
  expenses: z
    .array(z.object({ amount: cash.refine((value) => value > 0, 'Lớn hơn 0'), reason: requiredText(120) }))
    .max(30),
  counts: z.record(
    z.enum(DENOMINATIONS.map(String) as [string, ...string[]]),
    z.number().int().min(0).max(MAX_NOTES),
  ),
  envelope: cash.default(0),
  note: optionalText(500),
  /** Ảnh phiếu POS đã gửi lên qua `/app/cash/photos`; ảnh của sổ không có trong danh sách thì bị xoá. */
  photoIds: z
    .array(z.string().uuid('Ảnh không hợp lệ'))
    .min(MIN_PHOTOS, 'Chụp ảnh phiếu báo cáo từ máy POS')
    .max(MAX_PHOTOS, `Tối đa ${MAX_PHOTOS} ảnh`)
    .refine((ids) => new Set(ids).size === ids.length, 'Ảnh bị trùng'),
});

export const cashReviewSchema = z
  .object({ decision: z.enum(['confirm', 'return']), note: optionalText(500) })
  .refine(({ decision, note }) => decision === 'confirm' || Boolean(note), {
    message: 'Ghi rõ cần sửa gì',
    path: ['note'],
  });

/** Khoảng ngày của trang Sổ chốt ca; giá trị sai coi như không lọc. */
export const cashListQuerySchema = z.object({
  from: isoDate.optional().catch(undefined),
  to: isoDate.optional().catch(undefined),
});

export type CashReceiveInput = z.infer<typeof cashReceiveSchema>;
export type CashOpeningInput = z.infer<typeof cashOpeningSchema>;
export type CashCloseInput = z.infer<typeof cashCloseSchema>;
export type CashReviewInput = z.infer<typeof cashReviewSchema>;
export type CashListQuery = z.infer<typeof cashListQuerySchema>;
