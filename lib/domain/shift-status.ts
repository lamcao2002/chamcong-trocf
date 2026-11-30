import type { DayStatus } from '@/lib/engine/types';

/** Việc nhân viên làm được với một lỗi: gửi đơn đúng loại, giải trình, hoặc chỉ chờ quản lý. */
export type IssueAction = 'forgot' | 'late' | 'early' | 'explain' | null;

export type ShiftIssue = {
  key: string;
  text: string;
  action: IssueAction;
  /** Đã gửi đơn đang chờ hoặc đã giải trình cho lỗi này; lỗi không cần nhân viên làm gì cũng tính là đã gửi. */
  answered: boolean;
};

export type ShiftTone = 'ok' | 'todo' | 'late' | 'waiting' | 'info' | 'muted';

/** Bước của thanh tiến trình: 0 bạn gửi, 1 chờ quản lý, 2 xong. */
export type ShiftStep = 0 | 1 | 2;

type RequestRef = { type: string; status: string; kind?: string | null };

export type ShiftStatusInput = {
  status: DayStatus;
  flags: readonly string[];
  lateMin: number;
  earlyMin: number;
  waivedLate: boolean;
  waivedEarly: boolean;
  otProposed: number;
  otApproved: number;
  explanation: { status: string } | null;
  requests: readonly RequestRef[];
  approval: object | null;
};

/** Lỗi đóng bằng đơn hoặc giải trình; OT chờ chỉ có quản lý quyết. */
const FLAG_ISSUES: Record<string, { text: string; action: IssueAction }> = {
  thieu_vao: { text: 'Quên chấm vào', action: 'forgot' },
  thieu_ra: { text: 'Quên chấm ra', action: 'forgot' },
  vang: { text: 'Vắng, không có lần chấm nào', action: 'explain' },
  gps: { text: 'Chấm ngoài vùng', action: 'explain' },
  sai_ca: { text: 'Chọn nhầm ca khi chấm', action: 'explain' },
  ngoai_lich: { text: 'Làm ca ngoài lịch', action: 'explain' },
};

const STATUS_LABELS: Partial<Record<DayStatus, { label: string; tone: ShiftTone }>> = {
  nua_cong: { label: 'Thiếu công', tone: 'late' },
  nghi_phep: { label: 'Nghỉ phép', tone: 'info' },
  le: { label: 'Nghỉ lễ', tone: 'muted' },
  chua_toi: { label: 'Chưa tới ca', tone: 'muted' },
  dang_lam: { label: 'Đang làm', tone: 'muted' },
  nghi: { label: 'Nghỉ', tone: 'muted' },
};

function answeredBy(action: IssueAction, { explanation, requests }: ShiftStatusInput): boolean {
  const pending = (type: string, kind?: string) =>
    requests.some((row) => row.type === type && row.status === 'pending' && (!kind || row.kind === kind));
  if (action === 'forgot') return pending('forgot');
  if (action === 'late') return pending('late_early', 'late');
  if (action === 'early') return pending('late_early', 'early');
  if (action === 'explain') return explanation !== null && explanation.status !== 'rejected';
  return true;
}

/** Lỗi còn mở của ca, viết bằng lời thường, kèm việc nhân viên nên làm. */
export function shiftIssues(input: ShiftStatusInput): ShiftIssue[] {
  const issue = (key: string, text: string, action: IssueAction): ShiftIssue => ({
    key,
    text,
    action,
    answered: answeredBy(action, input),
  });
  const pendingOt = input.otProposed - input.otApproved;
  return [
    ...input.flags.flatMap((flag) => {
      const known = FLAG_ISSUES[flag];
      return known ? [issue(flag, known.text, known.action)] : [];
    }),
    ...(input.lateMin > 0 && !input.waivedLate ? [issue('muon', `Muộn ${input.lateMin} phút`, 'late')] : []),
    ...(input.earlyMin > 0 && !input.waivedEarly
      ? [issue('ve_som', `Về sớm ${input.earlyMin} phút`, 'early')]
      : []),
    ...(input.flags.includes('ot_cho') && pendingOt > 0
      ? [issue('ot_cho', `Làm thêm ${pendingOt} phút, chờ quản lý duyệt OT`, null)]
      : []),
  ];
}

/**
 * Trạng thái một ca ở app nhân viên: nhãn, màu, lỗi còn mở và bước tiến trình. Lỗi cần đơn hoặc giải
 * trình mà chưa gửi là Cần xử lý; chỉ còn muộn/sớm chưa gửi đơn là Muộn/về sớm; gửi hết là Chờ quản lý.
 */
export function shiftStatus(input: ShiftStatusInput) {
  const issues = shiftIssues(input);
  const open = issues.filter(({ answered }) => !answered);
  const handled =
    input.approval !== null ||
    input.explanation !== null ||
    input.requests.some(({ status }) => status === 'approved');

  if (issues.length === 0) {
    const fixed = STATUS_LABELS[input.status];
    const { label, tone } = handled
      ? { label: 'Đã xử lý', tone: 'ok' as const }
      : (fixed ?? { label: 'Đủ công', tone: 'ok' as const });
    return { label, tone, issues, step: handled ? (2 as ShiftStep) : null };
  }
  if (open.some(({ action }) => action === 'forgot' || action === 'explain')) {
    return { label: 'Cần xử lý', tone: 'todo' as ShiftTone, issues, step: 0 as ShiftStep };
  }
  if (open.length > 0)
    return { label: 'Muộn/về sớm', tone: 'late' as ShiftTone, issues, step: 0 as ShiftStep };
  return { label: 'Chờ quản lý', tone: 'waiting' as ShiftTone, issues, step: 1 as ShiftStep };
}

export type ShiftStatus = ReturnType<typeof shiftStatus>;
