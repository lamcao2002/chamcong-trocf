'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Tag } from 'antd';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { MAX_CASH } from '@/lib/domain/cash';
import { formatClock, formatDate, formatMoney, formatNumber } from '@/lib/format';
import type { CashClosingView, MyCashView } from '@/lib/services/cash';
import { CASH_STATUS, CashSheet, DiffTag } from './CashSheet';
import styles from './EmployeeScreen.module.css';

type CashCardProps = { brandColor: string | null; reloadKey: number };

/** Thẻ Két tiền ở màn Chấm công cho Pha chế trong ca: nhận két đầu ca, chốt két cuối ca. */
export function CashCard({ brandColor, reloadKey }: CashCardProps) {
  const toast = useToast();
  const [view, setView] = useState<MyCashView | null>(null);
  const [recount, setRecount] = useState(false);
  const [opening, setOpening] = useState('');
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
  const { closing, previous } = view;
  const counted = Number(opening.replace(/\D/g, ''));
  const mustCount = !previous || recount;

  const receive = async () => {
    if (mustCount && (!opening || counted > MAX_CASH)) {
      toast.error('Nhập số tiền đếm được trong két');
      return;
    }
    setSaving(true);
    const result = await apiRequest('/api/v1/app/cash/receive', 'POST', {
      opening: mustCount ? counted : null,
      openingNote: openingNote.trim() || null,
    });
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success('Đã nhận két');
    setRecount(false);
    void load();
  };

  return (
    <section className={`${styles.card} ${styles.followCard}`} aria-label="Két tiền">
      <div className={styles.requestRow}>
        <strong>Két tiền</strong>
        {closing ? (
          <Tag color={CASH_STATUS[closing.status].color}>{CASH_STATUS[closing.status].label}</Tag>
        ) : (
          <Tag color="processing">Chưa nhận két</Tag>
        )}
      </div>

      {!closing ? (
        <>
          {previous ? (
            <p className={styles.resultLine}>
              {previous.shiftName} {formatDate(previous.date).slice(0, 5)}
              {previous.closerName ? ` · ${previous.closerName} chốt` : ''}: tổng thực{' '}
              {formatMoney(previous.counted)}
              {previous.envelope > 0 ? `, phong bì ${formatMoney(previous.envelope)}` : ''}. Còn lại trong két{' '}
              <strong>{formatMoney(previous.remaining)}</strong>
            </p>
          ) : (
            <p className={styles.resultLine}>Chưa có sổ chốt ca trước. Đếm két rồi nhập số tiền đầu ca.</p>
          )}
          {mustCount ? (
            <div className={styles.cashReceive}>
              <Input
                inputMode="numeric"
                aria-label="Đầu ca đếm được"
                placeholder="Số tiền đếm được"
                addonAfter="đ"
                value={opening ? formatNumber(counted) : ''}
                onChange={(event) => setOpening(event.target.value)}
              />
              {previous ? (
                <Input.TextArea
                  rows={2}
                  maxLength={300}
                  aria-label="Lý do lệch giao ca"
                  placeholder="Lý do đếm khác sổ ca trước"
                  value={openingNote}
                  onChange={(event) => setOpeningNote(event.target.value)}
                />
              ) : null}
            </div>
          ) : null}
          <div className={styles.cashActions}>
            <Button type="primary" loading={saving} onClick={() => void receive()}>
              {mustCount ? 'Nhận két' : `Nhận két · đúng ${formatMoney(previous!.remaining)}`}
            </Button>
            {previous ? (
              <Button onClick={() => setRecount(!recount)}>{recount ? 'Đếm đúng rồi' : 'Đếm khác'}</Button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <p className={styles.resultLine}>
            {closing.receiverName ?? 'Người đã nghỉ'} nhận két lúc {formatClock(closing.receivedAt)} · Đầu ca{' '}
            {formatMoney(closing.opening)}
          </p>
          {closing.closedAt && closing.counted !== null ? (
            <p className={styles.resultLine}>
              Chốt lúc {formatClock(closing.closedAt)} · Tổng thực {formatMoney(closing.counted)}{' '}
              <DiffTag diff={closing.diff} />
            </p>
          ) : null}
          {closing.reviewNote ? <p className={styles.invHint}>Quản trị ghi: {closing.reviewNote}</p> : null}
          <Button
            type={closing.status === 'received' ? 'primary' : 'default'}
            onClick={() => setOpen(closing)}
          >
            {closing.status === 'received'
              ? 'Chốt két'
              : closing.canEdit
                ? 'Sửa sổ chốt ca'
                : 'Xem sổ chốt ca'}
          </Button>
        </>
      )}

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
