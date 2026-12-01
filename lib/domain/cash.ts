/** Mệnh giá tiền mặt đếm ở két, lớn trước nhỏ sau như sổ giấy. */
export const DENOMINATIONS = [
  500_000, 200_000, 100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000,
] as const;
export type Denomination = (typeof DENOMINATIONS)[number];

/** Số tờ tối đa của một mệnh giá; đủ cho két quán, chặn gõ nhầm thêm chữ số. */
export const MAX_NOTES = 9_999;
/** Số tiền tối đa của một ô nhập (doanh thu, khoản chi, phong bì, đầu ca). */
export const MAX_CASH = 1_000_000_000;
/** [Đề xuất] Ảnh phiếu báo cáo POS: ít nhất 1, tối đa 3 mỗi sổ. */
export const MIN_PHOTOS = 1;
export const MAX_PHOTOS = 3;
/** Ảnh nén trên điện thoại trước khi gửi: cạnh dài 1600 px, JPEG chất lượng 0,7 (khoảng 200 KB). */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_QUALITY = 0.7;
/** Ảnh đã nén vượt mức này là ảnh lạ, từ chối. */
export const MAX_PHOTO_BYTES = 2_000_000;
/** Ảnh giữ chừng này tháng tính từ lúc chốt sổ, rồi cron xoá; sổ vẫn giữ số liệu. */
export const PHOTO_RETENTION_MONTHS = 3;

export type NoteCounts = Partial<Record<Denomination, number>>;

/** Tổng thực: mệnh giá × số tờ, cộng lại. */
export function countedTotal(counts: NoteCounts): number {
  return DENOMINATIONS.reduce((total, value) => total + value * (counts[value] ?? 0), 0);
}

/** Tổng sổ sách: đầu ca + doanh thu tiền mặt − các khoản chi. Chuyển khoản không vào két. */
export function expectedTotal({
  opening,
  cashRevenue,
  expenses,
}: {
  opening: number;
  cashRevenue: number;
  expenses: readonly { amount: number }[];
}): number {
  return opening + cashRevenue - expenses.reduce((total, { amount }) => total + amount, 0);
}

/** Lệch: âm là thiếu tiền, dương là dư. */
export const cashDiff = (counted: number, expected: number) => counted - expected;

/** Tiền còn lại trong két sau khi cất phong bì: thành đầu ca của ca sau. */
export const remainingCash = (counted: number, envelope: number) => counted - envelope;

/** [Đề xuất] Số lần nhận két đếm lệch sổ ca trước; lần cuối vẫn lệch thì hiện số lệch, nhận với số đó. */
export const MAX_RECEIVE_ATTEMPTS = 2;
/** [Đề xuất] Người nhận két huỷ được trong chừng này phút khi chưa chốt (nhận nhầm người, nhầm ca). */
export const CANCEL_RECEIVE_MINUTES = 10;

/**
 * Đối chiếu giao ca: `none` là không có sổ trước để so, `pending` là ca trước chưa chốt, còn lại so đầu
 * ca đếm được với tiền ca trước để lại.
 */
export type OpeningCheck = 'none' | 'pending' | 'match' | 'mismatch';

type PreviousCash = { counted: number | null; envelope: number };

export function openingCheck(
  opening: number,
  previous: PreviousCash | null,
): { check: OpeningCheck; expected: number | null; diff: number | null } {
  if (!previous) return { check: 'none', expected: null, diff: null };
  if (previous.counted === null) return { check: 'pending', expected: null, diff: null };
  const expected = remainingCash(previous.counted, previous.envelope);
  const diff = cashDiff(opening, expected);
  return { check: diff === 0 ? 'match' : 'mismatch', expected, diff };
}

/** Sổ khớp cả đầu ca lẫn cuối ca thì tự xác nhận khi hết hạn sửa; ca trước chưa chốt thì chưa tính là khớp. */
export const isCleanClosing = (diff: number | null, check: OpeningCheck) =>
  diff === 0 && (check === 'match' || check === 'none');

/** Sổ chốt trước mốc này thì ảnh đã quá hạn lưu. */
export function photoExpiryCutoff(now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - PHOTO_RETENTION_MONTHS);
  return cutoff;
}

/** Phong bì không âm và không vượt tiền đếm được. */
export const envelopeFits = (counted: number, envelope: number) => envelope >= 0 && envelope <= counted;
