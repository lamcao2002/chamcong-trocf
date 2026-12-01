import { addDays, atMinute } from '@/lib/engine/time';
import { vietnamToday } from './date';

const DAY_MINUTES = 24 * 60;

export function toMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Ca qua đêm khi giờ ra nhỏ hơn giờ vào (US05). */
export function isOvernight(startTime: string, endTime: string): boolean {
  return toMinutes(endTime) < toMinutes(startTime);
}

type ShiftTimes = {
  startTime: string;
  endTime: string;
  breakStart?: string | null;
  breakEnd?: string | null;
};

/** Trải mốc giờ lên trục tính từ giờ vào ca, để ca qua đêm so sánh được. */
export function offsetFrom(startTime: string, time: string): number {
  return (toMinutes(time) - toMinutes(startTime) + DAY_MINUTES) % DAY_MINUTES;
}

export function shiftSpanMinutes({ startTime, endTime }: ShiftTimes): number {
  return offsetFrom(startTime, endTime);
}

/** Giờ nghỉ nằm trọn trong ca và nhỏ hơn thời lượng ca. */
export function isBreakInsideShift(shift: ShiftTimes): boolean {
  if (!shift.breakStart || !shift.breakEnd) return true;
  const from = offsetFrom(shift.startTime, shift.breakStart);
  const to = offsetFrom(shift.startTime, shift.breakEnd);
  return from > 0 && to > from && to < shiftSpanMinutes(shift);
}

/** Số phút làm của ca sau khi trừ nghỉ. */
export function shiftWorkMinutes(shift: ShiftTimes): number {
  const span = shiftSpanMinutes(shift);
  if (!shift.breakStart || !shift.breakEnd) return span;
  return span - (offsetFrom(shift.startTime, shift.breakEnd) - offsetFrom(shift.startTime, shift.breakStart));
}

/** Nhãn của form ca: "Làm 7 giờ 30 phút (đã trừ nghỉ)", "Làm 5 giờ". */
export function shiftWorkLabel(shift: ShiftTimes): string {
  const minutes = shiftWorkMinutes(shift);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [hours ? `${hours} giờ` : '', rest ? `${rest} phút` : ''].filter(Boolean).join(' ');
  return `Làm ${parts || '0 phút'}${shift.breakStart && shift.breakEnd ? ' (đã trừ nghỉ)' : ''}`;
}

/** Mốc của ca trong ngày, cùng cách đo với `nearestShift`: ca qua đêm sau 0 giờ vẫn là "chưa tới". */
function shiftWindow(shift: ShiftTimes) {
  const start = toMinutes(shift.startTime);
  return { start, end: start + shiftSpanMinutes(shift) };
}

export type ShiftPhase = 'upcoming' | 'current' | 'past';

/** Ca chưa tới, đang diễn ra hay đã qua lúc `now` ("HH:MM" giờ Việt Nam). */
export function shiftPhase(shift: ShiftTimes, now: string): ShiftPhase {
  const minute = toMinutes(now);
  const { start, end } = shiftWindow(shift);
  if (minute < start) return 'upcoming';
  return minute < end ? 'current' : 'past';
}

export type LateRule = ShiftTimes & { graceMin: number; lateCheck: boolean };
type GraceMode = 'toan_bo' | 'phan_vuot';

/** Cùng luật với engine: trong phút cho phép thì 0, `toan_bo` tính cả phút cho phép, `phan_vuot` chỉ phần vượt. */
function beyondGrace(raw: number, shift: Pick<LateRule, 'graceMin' | 'lateCheck'>, graceMode: GraceMode) {
  if (!shift.lateCheck || raw <= shift.graceMin) return 0;
  return graceMode === 'toan_bo' ? raw : raw - shift.graceMin;
}

/** Số phút muộn nếu chấm VÀO lúc `now`. Chỉ để báo trước, số thật do engine tính. */
export function lateIfInAt(shift: LateRule, now: string, graceMode: GraceMode): number {
  if (shiftPhase(shift, now) !== 'current') return 0;
  return beyondGrace(toMinutes(now) - shiftWindow(shift).start, shift, graceMode);
}

/** Số phút về sớm nếu chấm RA lúc `now`, so với giờ ra `endAt` của ca đang mở. Chỉ để báo trước. */
export function earlyIfOutAt(
  shift: Pick<LateRule, 'graceMin' | 'lateCheck'>,
  endAt: Date,
  now: Date,
  graceMode: GraceMode,
): number {
  const raw = Math.floor((endAt.getTime() - now.getTime()) / 60_000);
  return raw > 0 ? beyondGrace(raw, shift, graceMode) : 0;
}

/**
 * Giờ vào, giờ ra thật của ca mà lần VÀO lúc `inAt` thuộc về. Ca bắt đầu ở ngày của lần vào; nếu thế thì
 * còn hơn 12 giờ mới tới giờ vào, lần vào thuộc ca qua đêm bắt đầu từ hôm trước.
 */
export function shiftSpanAround(shift: ShiftTimes, inAt: Date): { startAt: Date; endAt: Date } {
  const date = vietnamToday(inAt);
  let startAt = atMinute(date, toMinutes(shift.startTime));
  if (startAt.getTime() - inAt.getTime() > 12 * 60 * 60_000) {
    startAt = atMinute(addDays(date, -1), toMinutes(shift.startTime));
  }
  return { startAt, endAt: new Date(startAt.getTime() + shiftSpanMinutes(shift) * 60_000) };
}

/**
 * Ca gần giờ hiện tại nhất để chấm VÀO: ca đang diễn ra, không có thì ca sắp tới hoặc vừa hết gần nhất.
 * Đúng giờ giao ca thì ca sắp bắt đầu thắng ca vừa hết. `now` là "HH:MM" giờ Việt Nam.
 */
export function nearestShift<T extends ShiftTimes>(list: readonly T[], now: string): T | null {
  const minute = toMinutes(now);
  const gap = (shift: T) => {
    const start = toMinutes(shift.startTime);
    const end = start + shiftSpanMinutes(shift);
    if (minute < start) return start - minute;
    return minute < end ? 0 : minute - end + 1;
  };
  return list.reduce<T | null>(
    (best, shift) => (best === null || gap(shift) < gap(best) ? shift : best),
    null,
  );
}
