'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Button, Drawer, Input, Skeleton, Tag } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { vietnamToday } from '@/lib/domain/date';
import { shiftStatus, type IssueAction, type ShiftStep } from '@/lib/domain/shift-status';
import { countDayGroups } from '@/lib/domain/symbols';
import { addDays, mondayOf, weekDay } from '@/lib/engine/time';
import { formatClock, formatDate, formatDayLabel, formatDecimal } from '@/lib/format';
import type { MyScheduleView, MyTimesheetView } from '@/lib/services/timesheet';
import { themeCssVars } from '@/lib/theme/tokens';
import { MAX_LATE_MINUTES } from '@/lib/validation/request';
import styles from './EmployeeScreen.module.css';

const MIN_REASON = 10;
// Quên chấm đi bằng Đơn quên chấm để có giờ thật, không nằm trong lý do giải trình
const QUICK_REASONS = ['Điện thoại hết pin', 'Đi mua hàng cho quán', 'Đã báo quản lý trước'];
const REQUEST_STATUS: Record<string, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Bị từ chối',
};
const ACTION_LABELS: Record<Exclude<IssueAction, null>, string> = {
  forgot: 'Gửi đơn quên chấm',
  late: 'Gửi đơn muộn/sớm',
  early: 'Gửi đơn muộn/sớm',
  explain: 'Giải trình',
};
const STEPS = ['Bạn gửi', 'Quản lý xem', 'Xong'];

/** Sheet Tạo đơn mở sẵn một loại đơn, điền sẵn ngày và ca. */
export type RequestPreset = { type: 'forgot' | 'late_early'; values: Record<string, unknown> };
const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

type Day = MyTimesheetView['days'][number];
type DayRow = Day['records'][number];

const draftKey = (date: string, shiftId: string | null) => `chamcong.draft.${date}.${shiftId ?? 'none'}`;

/** Nháp chỉ để đỡ gõ lại; Safari có thể chặn bộ nhớ nên lỗi thì bỏ qua. */
function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Không lưu được nháp thì người dùng gõ lại khi mở lần sau
  }
}

/** "29/11 16:13" theo giờ Việt Nam. */
const sentAt = (at: Date | string) =>
  `${formatDate(vietnamToday(new Date(at))).slice(0, 5)} ${formatClock(at)}`;

type ExplainFormProps = { row: DayRow; onSent: () => void; onCancel: () => void };

function ExplainForm({ row, onSent, onCancel }: ExplainFormProps) {
  const toast = useToast();
  const key = draftKey(row.date, row.shiftId);
  const [reason, setReason] = useState(() => row.explanation?.reason ?? readDraft(key));
  const [saving, setSaving] = useState(false);
  const ready = reason.trim().length >= MIN_REASON;

  const update = (value: string) => {
    setReason(value);
    writeDraft(key, value);
  };

  const send = async () => {
    setSaving(true);
    const result = await apiRequest('/api/v1/app/explanations', 'POST', {
      date: row.date,
      shiftId: row.shiftId,
      reason: reason.trim(),
    });
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    writeDraft(key, '');
    toast.success('Đã gửi giải trình');
    onSent();
  };

  return (
    <div className={styles.explain}>
      <div className={styles.choices}>
        {QUICK_REASONS.map((text) => (
          <Tag.CheckableTag key={text} checked={reason === text} onChange={() => update(text)}>
            {text}
          </Tag.CheckableTag>
        ))}
      </div>
      <Input.TextArea
        rows={3}
        maxLength={500}
        aria-label="Lý do giải trình"
        placeholder={`Lý do, ít nhất ${MIN_REASON} ký tự`}
        value={reason}
        onChange={(event) => update(event.target.value)}
      />
      <Button type="primary" block loading={saving} disabled={!ready} onClick={() => void send()}>
        {row.explanation ? 'Lưu giải trình' : 'Gửi giải trình'}
      </Button>
      <Button type="link" block onClick={onCancel}>
        Huỷ
      </Button>
    </div>
  );
}

function Progress({ step }: { step: ShiftStep }) {
  return (
    <ol className={styles.progress} aria-label={`Tiến trình: ${STEPS[step]}`}>
      {STEPS.map((label, index) => (
        <li key={label} className={index <= step ? styles.progressDone : undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}

type ShiftCardProps = {
  row: DayRow;
  onSent: () => void;
  onRequest: (preset: RequestPreset) => void;
};

/** Một ca trong ngày: nhãn trạng thái, lỗi bằng lời thường, nút đúng loại, đơn và giải trình đã gửi. */
function ShiftCard({ row, onSent, onRequest }: ShiftCardProps) {
  const [explaining, setExplaining] = useState(false);
  const { label, tone, issues, step } = shiftStatus(row);
  const firstExplain = issues.find(({ action, answered }) => action === 'explain' && !answered)?.key;
  const open = step !== null && step < 2;

  const act = (action: IssueAction) => {
    if (action === 'explain') setExplaining(true);
    if (action === 'forgot') onRequest({ type: 'forgot', values: { date: row.date, shiftId: row.shiftId } });
    if (action === 'late' || action === 'early') {
      // Đơn nhận tối đa MAX_LATE_MINUTES phút; muộn hơn thì điền mức tối đa
      const minutes = Math.min(action === 'late' ? row.lateMin : row.earlyMin, MAX_LATE_MINUTES);
      onRequest({
        type: 'late_early',
        values: { date: row.date, kind: action, minutes, shiftId: row.shiftId ?? '' },
      });
    }
  };

  return (
    <div className={styles.dayRecord}>
      <div className={styles.shiftHead}>
        <strong>
          {row.shiftName ?? 'Không gắn ca'}
          {row.shiftHours ? ` · ${row.shiftHours}` : ''}
        </strong>
        <span className={`${styles.stateTag} ${styles[`state_${tone}`]}`}>{label}</span>
      </div>
      <p className={styles.resultLine}>
        Vào {row.inAt ? formatClock(row.inAt) : '—'} · Ra {row.outAt ? formatClock(row.outAt) : '—'} ·{' '}
        {formatDecimal(row.cong)} công
      </p>

      {issues.length > 0 ? (
        <ul className={styles.issues}>
          {issues.map(({ key, text, action, answered }) => (
            <li key={key}>
              <span>⚠ {text}</span>
              {action && !answered && (action !== 'explain' || key === firstExplain) && !explaining ? (
                <Button size="small" onClick={() => act(action)}>
                  {ACTION_LABELS[action]}
                </Button>
              ) : null}
              {action && answered ? <span className={styles.muted}>Đã gửi</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {step !== null ? <Progress step={step} /> : null}

      {row.explanation && !explaining ? (
        <div className={styles.sentBox}>
          <span className={styles.muted}>Đã giải trình · {sentAt(row.explanation.sentAt)}</span>
          <p>&ldquo;{row.explanation.reason}&rdquo;</p>
          {open ? (
            <Button type="link" size="small" onClick={() => setExplaining(true)}>
              Sửa giải trình
            </Button>
          ) : null}
        </div>
      ) : null}
      {explaining ? (
        <ExplainForm
          row={row}
          onSent={() => {
            setExplaining(false);
            onSent();
          }}
          onCancel={() => setExplaining(false)}
        />
      ) : null}

      {row.requests.map(({ id, summary, status, createdAt }) => (
        <div key={id} className={styles.sentBox}>
          <span className={styles.muted}>
            Đơn đã gửi · {sentAt(createdAt)} · {REQUEST_STATUS[status] ?? status}
          </span>
          <p>{summary}</p>
        </div>
      ))}

      {row.approval ? (
        <div className={`${styles.sentBox} ${styles.doneBox}`}>
          <span>
            Quản lý đã xử lý · {sentAt(row.approval.at)} · {formatDecimal(row.cong)} công
          </span>
          {row.approval.note ? <p>Ghi chú: {row.approval.note}</p> : null}
        </div>
      ) : null}
      {step === 1 ? <p className={styles.muted}>Đang chờ quản lý xử lý</p> : null}
    </div>
  );
}

type DayDetailProps = { day: Day; onSent: () => void; onRequest: (preset: RequestPreset) => void };

function DayDetailView({ day, onSent, onRequest }: DayDetailProps) {
  if (day.records.length === 0) return <p className={styles.muted}>Ngày này không có ngày công.</p>;
  return (
    <>
      {day.records.map((row) => (
        <ShiftCard key={row.shiftId ?? 'none'} row={row} onSent={onSent} onRequest={onRequest} />
      ))}
    </>
  );
}

function WeekList({ week, title }: { week: string; title: string }) {
  const [view, setView] = useState<MyScheduleView | null>(null);

  useEffect(() => {
    void apiRequest<{ schedule: MyScheduleView }>(`/api/v1/app/schedule?week=${week}`, 'GET').then(
      (result) => {
        if (result.ok) setView(result.schedule);
      },
    );
  }, [week]);

  return (
    <div className={`${styles.card} ${styles.followCard}`}>
      <strong>{title}</strong>
      {view ? (
        <ul className={styles.timeline}>
          {view.days.map(({ date, isOff, holiday, shifts }) => (
            <li key={date}>
              <span>{formatDayLabel(date)}</span>
              <span className={styles.timelineSub}>
                {isOff ? 'Nghỉ' : ''}
                {shifts.map(({ name, startTime, endTime }) => `${name} ${startTime}–${endTime}`).join(', ')}
                {!isOff && shifts.length === 0 ? '—' : ''}
                {holiday ? ` · ${holiday}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Skeleton active paragraph={{ rows: 3 }} title={false} />
      )}
    </div>
  );
}

type ScheduleTabProps = {
  brandColor: string | null;
  /** Tăng khi gửi đơn ở sheet Tạo đơn, để tải lại trạng thái ca. */
  reloadKey: number;
  onRequest: (preset: RequestPreset) => void;
};

/** Màn M3: lịch tuần, lịch tháng có chấm màu, chi tiết ngày, giải trình, đơn của tôi nằm ở tab Tôi (US32, US33). */
export function ScheduleTab({ brandColor, reloadKey, onRequest }: ScheduleTabProps) {
  const toast = useToast();
  const [month, setMonth] = useState<string | undefined>();
  const [view, setView] = useState<MyTimesheetView | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const thisWeek = mondayOf(vietnamToday());

  const load = useCallback(async () => {
    const query = month ? `?month=${month}` : '';
    const result = await apiRequest<{ timesheet: MyTimesheetView }>(`/api/v1/app/timesheet${query}`, 'GET');
    if (result.ok) setView(result.timesheet);
    else toast.error(result.error);
  }, [month, toast]);

  // Gửi đơn ở sheet Tạo đơn xong thì tải lại trạng thái ca
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const selected = view?.days.find(({ date }) => date === selectedDate) ?? null;
  const leading = view ? (weekDay(view.period.from) + 6) % 7 : 0;

  return (
    <main className={styles.body}>
      <div className={styles.card}>
        <h1 className={styles.title}>Lịch &amp; công</h1>
        {view ? (
          <>
            <div className={styles.monthNav}>
              <button type="button" aria-label="Kỳ trước" onClick={() => setMonth(view.previousKey)}>
                <LeftOutlined />
              </button>
              <span>
                {formatDate(view.period.from).slice(0, 5)} – {formatDate(view.period.to)}
              </span>
              <button
                type="button"
                aria-label="Kỳ sau"
                disabled={!view.nextKey}
                onClick={() => setMonth(view.nextKey ?? undefined)}
              >
                <RightOutlined />
              </button>
            </div>
            <div className={styles.calendar}>
              {WEEKDAY_LABELS.map((label) => (
                <span key={label} className={styles.calendarHead}>
                  {label}
                </span>
              ))}
              {Array.from({ length: leading }, (_, index) => (
                <span key={index} aria-hidden />
              ))}
              {view.days.map((day) => (
                <button
                  key={day.date}
                  type="button"
                  disabled={day.date > view.today}
                  aria-label={`Ngày ${formatDate(day.date)}`}
                  className={`${styles.calendarDay} ${day.date === view.today ? styles.calendarToday : ''}`}
                  onClick={() => setSelectedDate(day.date)}
                >
                  {Number(day.date.slice(8))}
                  <span className={`${styles.dot} ${styles[`dot_${day.symbol}`] ?? ''}`} aria-hidden />
                </button>
              ))}
            </div>
            <ul className={styles.legend} aria-label="Chú thích màu">
              {countDayGroups(view.days.map(({ symbol }) => symbol))
                .filter(({ optional, days }) => !optional || days > 0)
                .map(({ key, title, symbols, days }) => (
                  <li key={key}>
                    <span className={`${styles.dot} ${styles[`dot_${symbols[0]}`]}`} aria-hidden />
                    <span className={styles.legendTitle}>{title}</span>
                    <span>{days} ngày</span>
                  </li>
                ))}
            </ul>
            <p className={styles.resultLine}>
              {formatDecimal(view.totals.cong)} công · muộn {view.totals.lateMin} phút
            </p>
            {view.totals.missing > 0 ? (
              <p className={styles.legendHint}>
                Quên chấm {view.totals.missing} lần: gửi Đơn quên chấm ở nút + để được tính công.
              </p>
            ) : null}
          </>
        ) : (
          <Skeleton active paragraph={{ rows: 5 }} title={false} />
        )}
      </div>

      <WeekList week={thisWeek} title="Tuần này" />
      <WeekList week={addDays(thisWeek, 7)} title="Tuần sau" />

      <Drawer
        open={selected !== null}
        title={selected ? formatDate(selected.date) : ''}
        placement="bottom"
        height="80%"
        destroyOnHidden
        onClose={() => setSelectedDate(null)}
      >
        {/* Drawer nằm ngoài vùng đặt biến CSS của màn */}
        <div style={themeCssVars(brandColor ?? undefined) as CSSProperties}>
          {selected ? (
            <DayDetailView
              day={selected}
              onSent={() => void load()}
              onRequest={(preset) => {
                // Sheet Tạo đơn mở thay cho drawer ngày, không chồng hai drawer
                setSelectedDate(null);
                onRequest(preset);
              }}
            />
          ) : null}
        </div>
      </Drawer>
    </main>
  );
}
