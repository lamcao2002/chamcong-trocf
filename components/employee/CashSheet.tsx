'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Grid, Input, InputNumber, Tag } from 'antd';
import { CameraOutlined, CloseOutlined, DeleteOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons';
import { useConfirmDiscard } from '@/components/common/useConfirmDiscard';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import {
  cashDiff,
  countedTotal,
  DENOMINATIONS,
  envelopeFits,
  expectedTotal,
  MAX_CASH,
  MAX_NOTES,
  MAX_PHOTOS,
  MIN_PHOTOS,
  remainingCash,
  type NoteCounts,
} from '@/lib/domain/cash';
import { formatClock, formatDate, formatMoney, formatNumber } from '@/lib/format';
import type { CashClosingView } from '@/lib/services/cash';
import { themeCssVars, tokens } from '@/lib/theme/tokens';
import styles from './EmployeeScreen.module.css';

export const CASH_STATUS: Record<CashClosingView['status'], { label: string; color: string }> = {
  received: { label: 'Đã nhận két', color: 'processing' },
  submitted: { label: 'Chờ xác nhận', color: 'default' },
  confirmed: { label: 'Đã xác nhận', color: 'success' },
  returned: { label: 'Cần sửa', color: 'error' },
};

export function DiffTag({ diff }: { diff: number | null }) {
  if (diff === null) return null;
  if (diff === 0) return <Tag color="success">Khớp</Tag>;
  return <Tag color="error">{diff < 0 ? `Thiếu ${formatMoney(-diff)}` : `Dư ${formatMoney(diff)}`}</Tag>;
}

/** Ô nhập tiền: hiện dấu chấm phân cách nghìn, lưu số đồng. */
function MoneyInput({
  value,
  onChange,
  label,
  disabled,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <InputNumber<number>
      min={0}
      max={MAX_CASH}
      precision={0}
      inputMode="numeric"
      aria-label={label}
      disabled={disabled}
      value={value}
      formatter={(input) => (input === undefined || String(input) === '' ? '' : formatNumber(Number(input)))}
      parser={(text) => Number((text ?? '').replace(/\D/g, ''))}
      addonAfter="đ"
      onChange={(next) => onChange(typeof next === 'number' ? next : null)}
      style={{ width: '100%' }}
    />
  );
}

type Expense = { key: number; amount: number | null; reason: string };
type Photo = { key: string; url: string };

type Draft = {
  cashRevenue: number | null;
  transferRevenue: number | null;
  expenses: Expense[];
  counts: NoteCounts;
  envelope: number | null;
  note: string;
};

function draftOf(closing: CashClosingView): Draft {
  return {
    cashRevenue: closing.cashRevenue,
    transferRevenue: closing.transferRevenue,
    expenses: closing.expenses.map(({ amount, reason }, key) => ({ key, amount, reason })),
    counts: closing.counts,
    envelope: closing.envelope,
    note: closing.note ?? '',
  };
}

type CashSheetProps = {
  /** Sổ đang mở; null là đóng. */
  closing: CashClosingView | null;
  /** Mở từ ca đang làm (gửi chốt ca) hay từ tab Tôi (sửa sổ của mình theo id). */
  mode: 'current' | 'history';
  brandColor: string | null;
  onClose: () => void;
  onChanged: () => void;
};

/** Sheet chốt két cuối ca, như sổ giấy: doanh thu, chi, số tờ từng mệnh giá, phong bì, ảnh phiếu POS. */
export function CashSheet({ closing, mode, brandColor, onClose, onChanged }: CashSheetProps) {
  const toast = useToast();
  const confirm = useConfirmDiscard();
  const desktop = Grid.useBreakpoint().lg ?? false;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(0);
  const asking = useRef(false);
  const photoUrls = useRef<string[]>([]);
  photoUrls.current = photos.map(({ url }) => url);

  useEffect(() => {
    if (!closing) return;
    setDraft(draftOf(closing));
    photoUrls.current.forEach((url) => URL.revokeObjectURL(url));
    setPhotos([]);
    setErrors({});
    setDirty(false);
    nextKey.current = closing.expenses.length;
  }, [closing]);

  // Ảnh chỉ nằm trên máy tới khi có nơi lưu: dọn link xem trước khi đóng sheet
  useEffect(() => () => photoUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const totals = useMemo(() => {
    if (!closing || !draft) return null;
    const expenses = draft.expenses.map(({ amount }) => ({ amount: amount ?? 0 }));
    const expected = expectedTotal({
      opening: closing.opening,
      cashRevenue: draft.cashRevenue ?? 0,
      expenses,
    });
    const counted = countedTotal(draft.counts);
    return { expected, counted, diff: cashDiff(counted, expected) };
  }, [closing, draft]);

  if (!closing || !draft || !totals) return null;
  // Từ tab Tôi chỉ sửa sổ đã chốt; sổ đang nhận két chốt ở thẻ Két tiền của ca
  const editable = closing.canEdit || (mode === 'current' && closing.status === 'received');
  const envelope = draft.envelope ?? 0;

  const change = (patch: Partial<Draft>, field?: string) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    if (field) setErrors(({ [field]: _cleared, ...rest }) => rest);
    setDirty(true);
  };
  const setExpense = (key: number, patch: Partial<Expense>) =>
    change(
      { expenses: draft.expenses.map((row) => (row.key === key ? { ...row, ...patch } : row)) },
      'expenses',
    );

  const requestClose = async () => {
    if (saving || asking.current) return;
    if (dirty && editable) {
      asking.current = true;
      const confirmed = await confirm();
      asking.current = false;
      if (!confirmed) return;
    }
    onClose();
  };

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const room = MAX_PHOTOS - photos.length;
    const added = [...files]
      .slice(0, room)
      .map((file) => ({ key: `${file.name}-${file.lastModified}`, url: URL.createObjectURL(file) }));
    if (files.length > room) toast.error(`Tối đa ${MAX_PHOTOS} ảnh`);
    setPhotos((current) => [...current, ...added]);
    setErrors(({ photoCount: _cleared, ...rest }) => rest);
    setDirty(true);
  };

  const submit = async () => {
    const local: Record<string, string> = {};
    if (draft.cashRevenue === null) local.cashRevenue = 'Nhập doanh thu tiền mặt, không có thì nhập 0';
    if (draft.transferRevenue === null)
      local.transferRevenue = 'Nhập doanh thu chuyển khoản, không có thì nhập 0';
    if (draft.expenses.some(({ amount, reason }) => !amount || !reason.trim())) {
      local.expenses = 'Mỗi khoản chi cần số tiền và lý do';
    }
    if (!envelopeFits(totals.counted, envelope)) local.envelope = `Tối đa ${formatMoney(totals.counted)}`;
    if (totals.diff !== 0 && !draft.note.trim()) local.note = 'Ghi lý do lệch';
    if (photos.length < MIN_PHOTOS && mode === 'current')
      local.photoCount = 'Chụp ảnh phiếu báo cáo từ máy POS';
    if (Object.keys(local).length > 0) {
      setErrors(local);
      toast.error(Object.values(local)[0]!);
      return;
    }

    const body = {
      cashRevenue: draft.cashRevenue,
      transferRevenue: draft.transferRevenue,
      expenses: draft.expenses.map(({ amount, reason }) => ({ amount, reason: reason.trim() })),
      counts: Object.fromEntries(DENOMINATIONS.map((value) => [String(value), draft.counts[value] ?? 0])),
      envelope,
      note: draft.note.trim() || null,
      // Sửa từ tab Tôi giữ số ảnh đã chụp lúc chốt nếu không chụp lại
      photoCount: photos.length > 0 ? photos.length : Math.max(closing.photoCount, MIN_PHOTOS),
    };
    setSaving(true);
    const result =
      mode === 'current'
        ? await apiRequest('/api/v1/app/cash/close', 'POST', body)
        : await apiRequest(`/api/v1/app/cash/closings/${closing.id}`, 'PATCH', body);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.fields ?? {});
      toast.error(result.error);
      return;
    }
    toast.success(closing.closedAt ? 'Đã lưu sổ chốt ca' : 'Đã chốt két');
    setDirty(false);
    onClose();
    onChanged();
  };

  const remaining = remainingCash(totals.counted, envelope);

  return (
    <Drawer
      open
      placement={desktop ? 'right' : 'bottom'}
      width={desktop ? tokens.formDrawerWidth : '100%'}
      height="calc(100% - 24px)"
      closable={false}
      destroyOnHidden
      onClose={() => void requestClose()}
      rootStyle={themeCssVars(brandColor ?? undefined)}
      rootClassName={styles.sheetRoot}
      title={null}
      footer={
        editable ? (
          <Button
            block
            type="primary"
            size="large"
            shape="round"
            icon={<SendOutlined />}
            loading={saving}
            onClick={() => void submit()}
          >
            {closing.closedAt ? 'Lưu sổ' : 'Chốt két'}
          </Button>
        ) : null
      }
      styles={{ footer: { padding: '12px 16px max(12px, env(safe-area-inset-bottom))' } }}
    >
      <span className={styles.sheetGrip} aria-hidden />
      <div className={styles.sheetHead}>
        <div>
          <h2 className={styles.sheetTitle}>Sổ chốt ca</h2>
          <p className={styles.muted}>
            {closing.shiftName} · {formatDate(closing.date)}
            {closing.receiverName ? ` · ${closing.receiverName} nhận két` : ''}
          </p>
        </div>
        <button
          type="button"
          className={styles.sheetClose}
          aria-label="Đóng"
          onClick={() => void requestClose()}
        >
          <CloseOutlined />
        </button>
      </div>

      {closing.status !== 'received' ? (
        <div className={styles.invStatus}>
          <Tag color={CASH_STATUS[closing.status].color}>{CASH_STATUS[closing.status].label}</Tag>
          {closing.editableUntil ? (
            <span className={styles.muted}>Sửa được tới {formatClock(closing.editableUntil)}</span>
          ) : null}
          {closing.reviewNote ? (
            <p className={styles.resultLine}>Quản trị ghi: {closing.reviewNote}</p>
          ) : null}
        </div>
      ) : null}

      <dl className={styles.cashLines}>
        <dt>Đầu ca</dt>
        <dd>{formatMoney(closing.opening)}</dd>
      </dl>
      {closing.openingNote ? <p className={styles.invHint}>Lệch giao ca: {closing.openingNote}</p> : null}

      <label className={styles.fieldLabel}>Doanh thu tiền mặt</label>
      <MoneyInput
        label="Doanh thu tiền mặt"
        disabled={!editable}
        value={draft.cashRevenue}
        onChange={(cashRevenue) => change({ cashRevenue }, 'cashRevenue')}
      />
      {errors.cashRevenue ? <p className={styles.invError}>{errors.cashRevenue}</p> : null}
      <label className={styles.fieldLabel}>Doanh thu chuyển khoản</label>
      <MoneyInput
        label="Doanh thu chuyển khoản"
        disabled={!editable}
        value={draft.transferRevenue}
        onChange={(transferRevenue) => change({ transferRevenue }, 'transferRevenue')}
      />
      <p className={styles.invHint}>Chỉ để ghi nhận, không tính vào két.</p>
      {errors.transferRevenue ? <p className={styles.invError}>{errors.transferRevenue}</p> : null}

      <h3 className={styles.invGroup}>Chi</h3>
      {draft.expenses.length === 0 ? <p className={styles.muted}>Không có khoản chi.</p> : null}
      {draft.expenses.map((row, index) => (
        <div key={row.key} className={styles.cashExpense}>
          <Input
            aria-label={`Lý do chi ${index + 1}`}
            placeholder="Lý do: mua đá, mua sữa…"
            maxLength={120}
            disabled={!editable}
            value={row.reason}
            onChange={(event) => setExpense(row.key, { reason: event.target.value })}
          />
          <div className={styles.cashExpenseAmount}>
            <MoneyInput
              label={`Số tiền chi ${index + 1}`}
              disabled={!editable}
              value={row.amount}
              onChange={(amount) => setExpense(row.key, { amount })}
            />
            {editable ? (
              <Button
                aria-label={`Bỏ khoản chi ${index + 1}`}
                icon={<DeleteOutlined />}
                onClick={() => change({ expenses: draft.expenses.filter(({ key }) => key !== row.key) })}
              />
            ) : null}
          </div>
        </div>
      ))}
      {editable ? (
        <Button
          block
          type="dashed"
          icon={<PlusOutlined />}
          onClick={() => {
            nextKey.current += 1;
            change({ expenses: [...draft.expenses, { key: nextKey.current, amount: null, reason: '' }] });
          }}
        >
          Thêm khoản chi
        </Button>
      ) : null}
      {errors.expenses ? <p className={styles.invError}>{errors.expenses}</p> : null}

      <h3 className={styles.invGroup}>Đếm két</h3>
      <table className={styles.cashTable}>
        <thead>
          <tr>
            <th scope="col">Mệnh giá</th>
            <th scope="col">Số tờ</th>
            <th scope="col">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {DENOMINATIONS.map((value) => {
            const notes = draft.counts[value] ?? null;
            return (
              <tr key={value}>
                <th scope="row">{formatNumber(value)}</th>
                <td>
                  <InputNumber<number>
                    min={0}
                    max={MAX_NOTES}
                    precision={0}
                    inputMode="numeric"
                    aria-label={`Số tờ ${formatNumber(value)}`}
                    placeholder="0"
                    disabled={!editable}
                    value={notes}
                    onChange={(next) =>
                      change({ counts: { ...draft.counts, [value]: typeof next === 'number' ? next : 0 } })
                    }
                    style={{ width: '100%' }}
                  />
                </td>
                <td>{notes ? formatNumber(value * notes) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <dl className={styles.cashLines}>
        <dt>Tổng (đầu ca + tiền mặt − chi)</dt>
        <dd>{formatMoney(totals.expected)}</dd>
        <dt>Tổng thực (đếm được)</dt>
        <dd>
          <strong>{formatMoney(totals.counted)}</strong>
        </dd>
        <dt>Lệch</dt>
        <dd>
          <DiffTag diff={totals.diff} />
        </dd>
      </dl>

      <label className={styles.fieldLabel}>Phong bì (cất riêng, không để lại két)</label>
      <MoneyInput
        label="Phong bì"
        disabled={!editable}
        value={draft.envelope}
        onChange={(next) => change({ envelope: next }, 'envelope')}
      />
      {errors.envelope ? <p className={styles.invError}>{errors.envelope}</p> : null}
      <dl className={styles.cashLines}>
        <dt>Còn lại trong két (đầu ca ca sau)</dt>
        <dd>
          <strong>{formatMoney(remaining)}</strong>
        </dd>
      </dl>

      <h3 className={styles.invGroup}>Ảnh phiếu báo cáo POS</h3>
      {mode === 'history' && closing.photoCount > 0 && photos.length === 0 ? (
        <p className={styles.muted}>Lúc chốt đã chụp {closing.photoCount} ảnh.</p>
      ) : null}
      {editable ? (
        <>
          <div className={styles.cashPhotos}>
            {photos.map(({ key, url }) => (
              <div key={key} className={styles.cashPhoto}>
                {/* Ảnh xem trước trên máy, chưa gửi lên hệ thống */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="Ảnh phiếu POS" />
                <button
                  type="button"
                  aria-label="Bỏ ảnh"
                  onClick={() => {
                    URL.revokeObjectURL(url);
                    setPhotos((current) => current.filter((photo) => photo.key !== key));
                  }}
                >
                  <CloseOutlined />
                </button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS ? (
              <label className={styles.cashPhotoAdd}>
                <CameraOutlined />
                <span>Chụp ảnh</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  aria-label="Chụp ảnh phiếu POS"
                  onChange={(event) => {
                    addPhotos(event.target.files);
                    event.target.value = '';
                  }}
                />
              </label>
            ) : null}
          </div>
          <p className={styles.invHint}>
            Tối đa {MAX_PHOTOS} ảnh. Ảnh hiện chỉ xem trên máy này, chưa lưu lên hệ thống (sẽ có sau).
          </p>
          {errors.photoCount ? <p className={styles.invError}>{errors.photoCount}</p> : null}
        </>
      ) : null}

      <label className={styles.fieldLabel}>Ghi chú{totals.diff !== 0 ? ' (bắt buộc khi lệch)' : ''}</label>
      <Input.TextArea
        rows={2}
        maxLength={500}
        aria-label="Ghi chú sổ chốt ca"
        disabled={!editable}
        status={errors.note ? 'error' : undefined}
        value={draft.note}
        onChange={(event) => change({ note: event.target.value }, 'note')}
      />
      {errors.note ? <p className={styles.invError}>{errors.note}</p> : null}
    </Drawer>
  );
}
