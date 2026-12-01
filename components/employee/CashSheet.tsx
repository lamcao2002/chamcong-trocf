'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Drawer, Grid, Image, Input, InputNumber, Tag } from 'antd';
import { CameraOutlined, CloseOutlined, DeleteOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons';
import { PhotoList } from '@/components/common/PhotoList';
import { useConfirmDiscard } from '@/components/common/useConfirmDiscard';
import { useToast } from '@/components/common/useToast';
import { apiRequest, apiUpload } from '@/lib/api/client';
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
  PHOTO_RETENTION_MONTHS,
  remainingCash,
  type NoteCounts,
} from '@/lib/domain/cash';
import { REQUEST_EDIT_MINUTES } from '@/lib/domain/request-window';
import { formatClock, formatDate, formatMoney, formatNumber } from '@/lib/format';
import type { CashClosingView } from '@/lib/services/cash';
import { themeCssVars, tokens } from '@/lib/theme/tokens';
import { compressPhoto } from './compressPhoto';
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

/** Đầu ca so với tiền ca trước để lại: khớp xanh, lệch đỏ, ca trước chưa chốt thì chưa đối chiếu. */
export function OpeningCheckLine({ closing }: { closing: CashClosingView }) {
  const from = closing.previous
    ? ` ${closing.previous.shiftName} ${formatDate(closing.previous.date).slice(0, 5)}`
    : ' ca trước';
  switch (closing.openingCheck) {
    case 'match':
      return <p className={styles.checkOk}>Khớp với{from}</p>;
    case 'mismatch':
      return (
        <p className={styles.checkOff}>
          Lệch giao ca: {closing.openingDiff! < 0 ? 'thiếu' : 'dư'}{' '}
          {formatMoney(Math.abs(closing.openingDiff!))} so với{from}
        </p>
      );
    case 'pending':
      return <p className={styles.invHint}>Chưa đối chiếu:{from} chưa chốt két</p>;
    default:
      return <p className={styles.invHint}>Sổ đầu tiên, không có ca trước để đối chiếu</p>;
  }
}

/** Ô nhập tiền: hiện dấu chấm phân cách nghìn, lưu số đồng. */
export function MoneyInput({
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
/** Ảnh đã lưu có `id`; ảnh mới chụp có `blob` đã nén, gửi lên lúc chốt rồi mới có `id`. */
type Photo = { key: string; url: string | null; blob: Blob | null; id: string | null };

const storedPhotos = (closing: CashClosingView): Photo[] =>
  (closing.photos ?? []).map(({ id, url }) => ({ key: id, url, blob: null, id }));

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
  const { modal } = App.useApp();
  const confirm = useConfirmDiscard();
  const desktop = Grid.useBreakpoint().lg ?? false;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const nextKey = useRef(0);
  const asking = useRef(false);
  const photoUrls = useRef<string[]>([]);
  // Chỉ link xem trước của ảnh mới chụp là của trình duyệt, phải dọn
  photoUrls.current = photos.flatMap(({ url, blob }) => (blob && url ? [url] : []));

  useEffect(() => {
    if (!closing) return;
    setDraft(draftOf(closing));
    photoUrls.current.forEach((url) => URL.revokeObjectURL(url));
    setPhotos(storedPhotos(closing));
    setErrors({});
    setDirty(false);
    nextKey.current = closing.expenses.length;
  }, [closing]);

  // Dọn link xem trước của ảnh mới chụp khi đóng sheet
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
    if (saving || compressing || asking.current) return;
    if (dirty && editable) {
      asking.current = true;
      const confirmed = await confirm();
      asking.current = false;
      if (!confirmed) return;
    }
    onClose();
  };

  const addPhotos = async (files: File[]) => {
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) toast.error(`Tối đa ${MAX_PHOTOS} ảnh`);
    setCompressing(true);
    const added: Photo[] = [];
    for (const file of files.slice(0, room)) {
      try {
        const blob = await compressPhoto(file);
        nextKey.current += 1;
        added.push({ key: `new-${nextKey.current}`, url: URL.createObjectURL(blob), blob, id: null });
      } catch {
        toast.error('Không đọc được ảnh, chụp lại');
      }
    }
    setCompressing(false);
    if (added.length === 0) return;
    setPhotos((current) => [...current, ...added]);
    setErrors(({ photoIds: _cleared, ...rest }) => rest);
    setDirty(true);
  };

  /** Gửi ảnh mới chụp, giữ `id` để bấm lại sau lỗi không gửi lại; trả danh sách id hoặc null khi lỗi. */
  const sendPhotos = async (): Promise<string[] | null> => {
    const ids: string[] = [];
    for (const [index, photo] of photos.entries()) {
      if (photo.id) {
        ids.push(photo.id);
        continue;
      }
      setProgress(`Đang gửi ảnh ${index + 1}/${photos.length}`);
      const form = new FormData();
      form.append('file', photo.blob!, 'phieu-pos.jpg');
      if (mode === 'history') form.append('closingId', closing.id);
      const sent = await apiUpload<{ photo: { id: string } }>('/api/v1/app/cash/photos', form);
      if (!sent.ok) {
        setProgress(null);
        setErrors(sent.fields ?? {});
        toast.error(sent.error);
        return null;
      }
      ids.push(sent.photo.id);
      setPhotos((current) =>
        current.map((row) => (row.key === photo.key ? { ...row, id: sent.photo.id } : row)),
      );
    }
    setProgress(null);
    return ids;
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
    if (photos.length < MIN_PHOTOS) local.photoIds = 'Chụp ảnh phiếu báo cáo từ máy POS';
    if (Object.keys(local).length > 0) {
      setErrors(local);
      toast.error(Object.values(local)[0]!);
      return;
    }

    // Hỏi lại trước khi gửi để tránh bấm nhầm: sau hạn sửa thì sổ khoá
    const sure = await new Promise<boolean>((resolve) =>
      modal.confirm({
        title: closing.closedAt ? 'Lưu sổ chốt ca?' : 'Chốt két?',
        content: (
          <dl className={styles.cashLines}>
            <dt>Tổng thực (đếm được)</dt>
            <dd>
              <strong>{formatMoney(totals.counted)}</strong>
            </dd>
            <dt>Lệch</dt>
            <dd>
              <DiffTag diff={totals.diff} />
            </dd>
            <dt>Phong bì</dt>
            <dd>{formatMoney(envelope)}</dd>
            <dt>Để lại két cho ca sau</dt>
            <dd>{formatMoney(remainingCash(totals.counted, envelope))}</dd>
            <dd className={styles.confirmNote}>Sau {REQUEST_EDIT_MINUTES} phút không tự sửa được nữa.</dd>
          </dl>
        ),
        okText: closing.closedAt ? 'Lưu sổ' : 'Chốt két',
        cancelText: 'Xem lại',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }),
    );
    if (!sure) return;

    setSaving(true);
    const photoIds = await sendPhotos();
    if (!photoIds) {
      setSaving(false);
      return;
    }
    const body = {
      cashRevenue: draft.cashRevenue,
      transferRevenue: draft.transferRevenue,
      expenses: draft.expenses.map(({ amount, reason }) => ({ amount, reason: reason.trim() })),
      counts: Object.fromEntries(DENOMINATIONS.map((value) => [String(value), draft.counts[value] ?? 0])),
      envelope,
      note: draft.note.trim() || null,
      photoIds,
    };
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
            disabled={compressing}
            onClick={() => void submit()}
          >
            {progress ?? (closing.closedAt ? 'Lưu sổ' : 'Chốt két')}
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
        <dt>Đầu ca (đếm được)</dt>
        <dd>{formatMoney(closing.opening)}</dd>
      </dl>
      <OpeningCheckLine closing={closing} />
      {closing.openingNote ? (
        <p className={styles.invHint}>Lý do lệch giao ca: {closing.openingNote}</p>
      ) : null}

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
      {editable ? (
        <>
          {closing.photos?.length === 0 && closing.photoCount > 0 && !closing.photosExpired ? (
            <p className={styles.invHint}>Ảnh lúc chốt chưa được lưu lên hệ thống, chụp lại phiếu POS.</p>
          ) : null}
          <Image.PreviewGroup>
            <div className={styles.cashPhotos}>
              {photos.map(({ key, url, blob }, index) => (
                <div key={key} className={styles.cashPhoto}>
                  {url ? (
                    <Image src={url} alt={`Ảnh phiếu POS ${index + 1}`} width={88} height={88} />
                  ) : (
                    <span className={styles.cashPhotoMissing}>Tải lại để xem</span>
                  )}
                  <button
                    type="button"
                    aria-label={`Bỏ ảnh ${index + 1}`}
                    disabled={saving}
                    onClick={() => {
                      if (blob && url) URL.revokeObjectURL(url);
                      setPhotos((current) => current.filter((photo) => photo.key !== key));
                      setDirty(true);
                    }}
                  >
                    <CloseOutlined />
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS ? (
                <label className={styles.cashPhotoAdd} aria-busy={compressing}>
                  <CameraOutlined />
                  <span>{compressing ? 'Đang nén…' : 'Chụp ảnh'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    disabled={compressing || saving}
                    aria-label="Chụp ảnh phiếu POS"
                    onChange={(event) => {
                      const files = [...(event.target.files ?? [])];
                      event.target.value = '';
                      void addPhotos(files);
                    }}
                  />
                </label>
              ) : null}
            </div>
          </Image.PreviewGroup>
          <p className={styles.invHint}>
            Tối đa {MAX_PHOTOS} ảnh. Ảnh được thu nhỏ trước khi gửi, lưu {PHOTO_RETENTION_MONTHS} tháng.
          </p>
          {errors.photoIds ? <p className={styles.invError}>{errors.photoIds}</p> : null}
        </>
      ) : (
        <PhotoList
          photos={closing.photos}
          expired={closing.photosExpired}
          count={closing.photoCount}
          alt="Ảnh phiếu POS"
          retentionMonths={PHOTO_RETENTION_MONTHS}
        />
      )}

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
