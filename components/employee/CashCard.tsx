'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Input, Tag } from 'antd';
import { WarningFilled } from '@ant-design/icons';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { MAX_RECEIVE_ATTEMPTS } from '@/lib/domain/cash';
import { formatClock, formatDate, formatMoney } from '@/lib/format';
import type { CashClosingView, MyCashView, ReceiveOutcome } from '@/lib/services/cash';
import { CASH_STATUS, CashSheet, DiffTag, MoneyInput, OpeningCheckLine } from './CashSheet';
import styles from './EmployeeScreen.module.css';

type CashCardProps = { brandColor: string | null; reloadKey: number };

const CASH_STEPS: readonly string[] = ['Nhận két', 'Chốt két', 'Xác nhận'];

function CashSteps({ status }: { status: CashClosingView['status'] | null }) {
  const step = status === null ? -1 : status === 'received' ? 0 : status === 'confirmed' ? 2 : 1;
  return (
    <ol className={styles.progress} aria-label={`Tiến trình: ${CASH_STEPS[step] ?? 'Chưa nhận két'}`}>
      {CASH_STEPS.map((label, index) => (
        <li key={label} className={index <= step ? styles.progressDone : undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** Kết quả của sổ đã chốt: chờ ai, sửa tới mấy giờ, hay quản trị đã xử lý ra sao. */
function ReviewLine({ closing }: { closing: CashClosingView }) {
  if (closing.status === 'received') return null;
  if (closing.status === 'returned') {
    return <p className={styles.checkOff}>Quản trị viên yêu cầu sửa: {closing.reviewNote}</p>;
  }
  if (closing.status === 'confirmed') {
    return (
      <p className={styles.checkOk}>
        {closing.autoConfirmed ? 'Khớp, tự xác nhận' : 'Quản trị viên đã xác nhận'}
        {closing.reviewNote ? `: ${closing.reviewNote}` : ''}
      </p>
    );
  }
  return (
    <p className={styles.invHint}>
      Chờ Quản trị viên xác nhận
      {closing.editableUntil ? ` · Sửa được tới ${formatClock(closing.editableUntil)}` : ''}
    </p>
  );
}

/**
 * Thẻ Két tiền ở màn Chấm công cho Pha chế trong ca. Nhận két là đếm mù: không thấy số ca trước để lại,
 * đếm rồi nhập tổng; lệch thì đếm lại, lệch đủ lượt mới biết lệch bao nhiêu và ghi lý do.
 */
export function CashCard({ brandColor, reloadKey }: CashCardProps) {
  const toast = useToast();
  const { modal } = App.useApp();
  const [view, setView] = useState<MyCashView | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [openingNote, setOpeningNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<CashClosingView | null>(null);

  const load = useCallback(async () => {
    const result = await apiRequest<{ cash: MyCashView }>('/api/v1/app/cash', 'GET');
    if (result.ok) setView(result.cash);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  if (!view?.shift || !view.canUse) return null;
  const { closing, previous, receive: receiving } = view;
  const mismatch = receiving?.mismatch ?? null;

  /** Hỏi lại trước khi ghi để tránh bấm nhầm. */
  const ask = (title: string, content: string, okText: string) =>
    new Promise<boolean>((resolve) =>
      modal.confirm({
        title,
        content,
        okText,
        cancelText: 'Đếm lại',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }),
    );

  const send = async (body: object) => {
    setSaving(true);
    const result = await apiRequest<ReceiveOutcome>('/api/v1/app/cash/receive', 'POST', body);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (result.outcome === 'received') {
      toast.success('Đã nhận két');
      setOpening(null);
      setOpeningNote('');
    } else if (result.outcome === 'recount') {
      setOpening(null);
      toast.error('Chưa khớp với sổ ca trước, đếm lại');
    }
    void load();
  };

  const receive = async () => {
    if (opening === null) {
      toast.error('Nhập tổng số tiền đếm được trong két');
      return;
    }
    const sure = await ask(
      `Nhận két với ${formatMoney(opening)}?`,
      'Đếm kỹ trước khi nhận. Nhận rồi không tự sửa được số đầu ca.',
      'Nhận két',
    );
    if (sure) await send({ opening });
  };

  const acceptMismatch = async () => {
    if (!openingNote.trim()) {
      toast.error('Ghi lý do lệch giao ca');
      return;
    }
    const sure = await ask(
      `Nhận két với ${formatMoney(mismatch!.counted)}?`,
      'Sổ sẽ ghi lệch giao ca, Quản trị viên và người chốt ca trước được báo.',
      'Nhận két',
    );
    if (sure) await send({ acceptMismatch: true, openingNote: openingNote.trim() });
  };

  const cancel = async () => {
    const sure = await new Promise<boolean>((resolve) =>
      modal.confirm({
        title: 'Huỷ nhận két?',
        content: 'Dùng khi nhận nhầm người hay nhầm ca. Sau khi huỷ, người nhận két phải đếm lại từ đầu.',
        okText: 'Huỷ nhận két',
        okButtonProps: { danger: true },
        cancelText: 'Không',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }),
    );
    if (!sure) return;
    const result = await apiRequest('/api/v1/app/cash/receive', 'DELETE');
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success('Đã huỷ nhận két');
    void load();
  };

  return (
    <section className={`${styles.card} ${styles.followCard}`} aria-label="Két tiền">
      <strong>Két tiền</strong>
      <CashSteps status={closing?.status ?? null} />

      {!closing && mismatch ? (
        <>
          <p className={styles.resultLine}>
            Bạn đã đếm {MAX_RECEIVE_ATTEMPTS} lần, lần cuối <strong>{formatMoney(mismatch.counted)}</strong>.
          </p>
          <p className={styles.checkOff}>
            {mismatch.diff < 0 ? 'Thiếu' : 'Dư'} {formatMoney(Math.abs(mismatch.diff))} so với{' '}
            {previous ? `${previous.shiftName} ${formatDate(previous.date).slice(0, 5)}` : 'ca trước'}
            {previous?.closerName ? ` · ${previous.closerName} chốt` : ''}
          </p>
          <div className={styles.cashReceive}>
            <Input.TextArea
              rows={2}
              maxLength={300}
              aria-label="Lý do lệch giao ca"
              placeholder="Lý do lệch giao ca"
              value={openingNote}
              onChange={(event) => setOpeningNote(event.target.value)}
            />
          </div>
          <div className={styles.cashActions}>
            <Button type="primary" loading={saving} onClick={() => void acceptMismatch()}>
              Nhận két với số này
            </Button>
          </div>
        </>
      ) : null}

      {!closing && !mismatch ? (
        <>
          {previous && !previous.closed ? (
            <p className={styles.invHint}>
              {previous.shiftName} {formatDate(previous.date).slice(0, 5)} chưa chốt két nên chưa đối chiếu
              được. Cứ đếm và nhập số thật.
            </p>
          ) : null}
          <p className={styles.resultLine}>Đếm tiền trong két rồi nhập tổng số.</p>
          {receiving && receiving.attemptsLeft < MAX_RECEIVE_ATTEMPTS ? (
            <p className={styles.note}>
              <WarningFilled /> Chưa khớp với sổ ca trước, đếm lại (còn {receiving.attemptsLeft} lần)
            </p>
          ) : null}
          <div className={styles.cashReceive}>
            <MoneyInput label="Tổng tiền đếm được" value={opening} onChange={setOpening} />
          </div>
          <div className={styles.cashActions}>
            <Button type="primary" loading={saving} onClick={() => void receive()}>
              Nhận két
            </Button>
          </div>
        </>
      ) : null}

      {closing ? (
        <>
          <dl className={styles.cashLines}>
            <dt>Đầu ca (đếm được)</dt>
            <dd>{formatMoney(closing.opening)}</dd>
            {closing.closedAt ? (
              <>
                <dt>Sổ sách</dt>
                <dd>{formatMoney(closing.expected ?? 0)}</dd>
                <dt>Tổng thực</dt>
                <dd>
                  <strong>{formatMoney(closing.counted ?? 0)}</strong>
                </dd>
                <dt>Lệch</dt>
                <dd>
                  <DiffTag diff={closing.diff} />
                </dd>
              </>
            ) : null}
          </dl>
          <p className={styles.invHint}>
            {closing.receiverName ?? 'Người đã nghỉ'} nhận két lúc {formatClock(closing.receivedAt)}
            {closing.closedAt
              ? ` · ${closing.closerName ?? 'Người đã nghỉ'} chốt lúc ${formatClock(closing.closedAt)}`
              : ''}
          </p>
          <OpeningCheckLine closing={closing} />
          <ReviewLine closing={closing} />
          <div className={styles.cashActions}>
            <Button
              type={closing.status === 'received' ? 'primary' : 'default'}
              onClick={() => setOpen(closing)}
            >
              {closing.status === 'received' ? 'Chốt két' : closing.canEdit ? 'Sửa sổ' : 'Xem sổ'}
            </Button>
            {closing.canCancel ? (
              <Button type="text" danger onClick={() => void cancel()}>
                Huỷ nhận két
              </Button>
            ) : null}
          </div>
        </>
      ) : null}

      <CashSheet
        closing={open}
        mode="current"
        brandColor={brandColor}
        onClose={() => setOpen(null)}
        onChanged={() => void load()}
      />
    </section>
  );
}

type CashClosingMine = CashClosingView & { isCloser: boolean };

/** Tab Tôi: sổ chốt ca tôi nhận két hoặc chốt két; người chốt sửa được khi cần sửa hoặc trong 10 phút. */
export function CashHistory({ brandColor, reloadKey }: CashCardProps) {
  const [rows, setRows] = useState<CashClosingMine[] | null>(null);
  const [open, setOpen] = useState<CashClosingMine | null>(null);
  // Người nhận két chỉ xem; người chốt sửa được khi sổ cho sửa. Giữ cùng object để sheet không nạp lại
  const shown = useMemo(() => (open ? { ...open, canEdit: open.canEdit && open.isCloser } : null), [open]);

  const load = useCallback(async () => {
    const result = await apiRequest<{ closings: CashClosingMine[] }>('/api/v1/app/cash/closings', 'GET');
    if (result.ok) setRows(result.closings);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  if (!rows || rows.length === 0) return null;

  return (
    <section className={`${styles.card} ${styles.followCard}`} aria-label="Sổ chốt ca của tôi">
      <strong>Sổ chốt ca của tôi</strong>
      <ul className={styles.requestList}>
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className={styles.invHistoryRow}
              aria-label={`Sổ ${row.shiftName} ${formatDate(row.date)}`}
              onClick={() => setOpen(row)}
            >
              <span>
                {row.shiftName} · {formatDate(row.date).slice(0, 5)}
                <span className={styles.timelineSub}>
                  {' '}
                  · {row.isCloser ? 'Tôi chốt' : 'Tôi nhận két'}
                  {row.counted !== null ? ` · ${formatMoney(row.counted)}` : ''}
                </span>
              </span>
              <span className={styles.invTags}>
                <DiffTag diff={row.diff} />
                <Tag color={CASH_STATUS[row.status].color}>{CASH_STATUS[row.status].label}</Tag>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <CashSheet
        closing={shown}
        mode="history"
        brandColor={brandColor}
        onClose={() => setOpen(null)}
        onChanged={() => void load()}
      />
    </section>
  );
}
