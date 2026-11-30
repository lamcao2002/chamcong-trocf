'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Drawer, Form, Grid, Input, InputNumber, Radio, Select, Typography } from 'antd';
import { CloseOutlined, DeleteOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons';
import { useConfirmDiscard } from '@/components/common/useConfirmDiscard';
import { useLeaveGuard } from '@/components/common/useLeaveGuard';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { MAX_QUANTITY, toCounter } from '@/lib/domain/inventory';
import { formatDayLabel, formatDecimal } from '@/lib/format';
import type { AppHome } from '@/lib/services/attendance';
import type { RegistrationView } from '@/lib/services/registrations';
import type { MyInventoryView } from '@/lib/services/inventory';
import type { StockOptions } from '@/lib/services/inventory-stock';
import type { PassableShift } from '@/lib/services/shift-pass';
import type { MyRequestView } from '@/lib/services/requests';
import { themeCssVars, tokens } from '@/lib/theme/tokens';
import { MAX_LATE_MINUTES } from '@/lib/validation/request';
import { inventoryChoices, SheetPicker, type SheetChoice } from './InventoryCard';
import type { InventorySource } from './InventorySheet';
import type { RequestPreset } from './ScheduleTab';
import { RegisterGrid } from './RegisterCard';
import {
  ForgotIcon,
  InventoryIcon,
  LateIcon,
  LeaveIcon,
  OvertimeIcon,
  RegisterIcon,
  SwapIcon,
} from './RequestIcons';
import styles from './EmployeeScreen.module.css';

/** `inventory` không phải đơn: ô Kiểm kê mở bảng đếm của ca đang làm. */
type RequestType =
  | 'leave'
  | 'forgot'
  | 'overtime'
  | 'late_early'
  | 'shift_swap'
  | 'shift_pass'
  | 'shift_register'
  | 'inventory'
  | 'nhap_kho'
  | 'lay_tu_kho';

/** Đơn kho của nguyên liệu, chỉ nhân viên Pha chế thấy; gửi tới API kho riêng. */
const STOCK_TYPES: readonly RequestType[] = ['nhap_kho', 'lay_tu_kho'];

type Candidate = { id: string; name: string; positionNames: string[] };
type Balance = { total: number; used: number; remaining: number };

/** Màu nền và màu nét của biểu tượng từng loại, lấy từ màu ngữ nghĩa của theme. */
const TYPES: { value: RequestType; label: string; icon: ReactNode; tone: string }[] = [
  { value: 'leave', label: 'Nghỉ phép', icon: <LeaveIcon />, tone: 'warn' },
  { value: 'late_early', label: 'Muộn / sớm', icon: <LateIcon />, tone: 'warn' },
  { value: 'overtime', label: 'Làm thêm', icon: <OvertimeIcon />, tone: 'ot' },
  { value: 'shift_pass', label: 'Pass ca', icon: <SwapIcon />, tone: 'info' },
  { value: 'shift_register', label: 'Đăng ký ca', icon: <RegisterIcon />, tone: 'brand' },
  { value: 'forgot', label: 'Quên chấm', icon: <ForgotIcon />, tone: 'danger' },
  { value: 'inventory', label: 'Kiểm kê', icon: <InventoryIcon />, tone: 'info' },
  { value: 'nhap_kho', label: 'Nhập kho', icon: <InventoryIcon />, tone: 'brand' },
  { value: 'lay_tu_kho', label: 'Lấy từ kho', icon: <InventoryIcon />, tone: 'ot' },
];

type StockLine = { itemId?: string; quantity?: number | null };

/** Lỗi theo dòng từ server ("lines.0.quantity") thành đường dẫn ô của Form.List. */
const fieldPath = (name: string) => name.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part));

const LEAVE_TYPES = [
  { value: 'annual', label: 'Phép năm' },
  { value: 'sick', label: 'Nghỉ ốm' },
  { value: 'unpaid', label: 'Không lương' },
];

const required = [{ required: true, message: 'Trường này là bắt buộc' }];

/** Mở lại form từ đơn đã gửi: ngày nằm ở cột, chi tiết từng loại nằm trong `payload`. */
function formValuesOf({ type, payload, fromDate, toDate, reason }: MyRequestView): Record<string, unknown> {
  const base = { reason: reason ?? '' };
  if (type === 'leave') return { ...base, leaveType: payload.leaveType, fromDate, toDate };
  if (type === 'forgot') {
    return {
      ...base,
      date: fromDate,
      shiftId: payload.shiftId,
      inTime: payload.inTime ?? undefined,
      outTime: payload.outTime ?? undefined,
    };
  }
  if (type === 'overtime')
    return { ...base, date: fromDate, when: payload.when, from: payload.from, to: payload.to };
  if (type === 'late_early') {
    return {
      ...base,
      date: fromDate,
      kind: payload.kind,
      minutes: payload.minutes,
      shiftId: payload.shiftId ?? '',
    };
  }
  return {
    ...base,
    offDate: payload.offDate,
    offShiftId: payload.offShiftId,
    workDate: payload.workDate,
    workShiftId: payload.workShiftId,
  };
}

type RequestSheetProps = {
  open: boolean;
  choices: AppHome['choices'];
  brandColor: string | null;
  /** Đơn đang sửa từ tab Tôi; null là tạo đơn mới. */
  editing: MyRequestView | null;
  /** Mở từ thẻ ca ở Lịch & công: loại đơn và ngày, ca điền sẵn. */
  preset?: RequestPreset | null;
  onClose: () => void;
  onSent: () => void;
  /** Đang trong ca có danh sách: mở bảng đếm (hoặc báo cáo đã gửi) thay cho sheet này. */
  onInventory: (source: InventorySource) => void;
};

/**
 * Sheet Tạo đơn: 6 loại đơn, Đăng ký ca chọn ngay trên lưới tuần sau (US29–US31, EMP-12, EMP-13).
 * Người ca cố định không có ô Đăng ký ca. Quy tắc chặn nằm ở server.
 */
export function RequestSheet({
  open,
  choices,
  brandColor,
  editing,
  preset = null,
  onClose,
  onSent,
  onInventory,
}: RequestSheetProps) {
  const toast = useToast();
  const desktop = Grid.useBreakpoint().lg ?? false;
  const confirmDiscard = useConfirmDiscard();
  const asking = useRef(false);
  const [form] = Form.useForm();
  const [type, setType] = useState<RequestType>('leave');
  const [balance, setBalance] = useState<Balance | null>(null);
  const [registration, setRegistration] = useState<RegistrationView | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const [passable, setPassable] = useState<PassableShift[] | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const slot = Form.useWatch('slot', form) as string | undefined;
  const stockLines = Form.useWatch('lines', form) as StockLine[] | undefined;
  const [stock, setStock] = useState<StockOptions | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Bấm ô Kiểm kê: các phiếu để chọn khi có nhiều phiếu, hoặc lý do chưa kiểm kê được. */
  const [inventory, setInventory] = useState<SheetChoice[] | string | null>(null);
  const [checking, setChecking] = useState(false);

  const registering = type === 'shift_register';
  const counting = type === 'inventory';
  const stocking = STOCK_TYPES.includes(type);
  const dirty = registering ? picked.length > 0 || note.trim() !== '' : formDirty;
  useLeaveGuard(open && dirty);

  const loadRegistration = async () => {
    const result = await apiRequest<{ registration: RegistrationView | null }>(
      '/api/v1/app/shift-registrations',
      'GET',
    );
    if (result.ok) setRegistration(result.registration);
  };

  useEffect(() => {
    if (!open) return;
    setType(editing ? (editing.type as RequestType) : (preset?.type ?? 'leave'));
    setInventory(null);
    setFormDirty(false);
    setPicked([]);
    setNote('');
    void apiRequest<{ balance: Balance }>('/api/v1/app/requests', 'GET').then((result) => {
      if (result.ok) setBalance(result.balance);
    });
    void apiRequest<StockOptions>('/api/v1/app/inventory/requests', 'GET').then((result) => {
      if (result.ok) setStock({ canRequest: result.canRequest, items: result.items });
    });
    void loadRegistration();
  }, [open, editing, preset]);

  const canRegister = registration !== null && registration.shifts.length > 0;
  const types = TYPES.filter(
    ({ value }) =>
      (value !== 'shift_register' || canRegister) && (!STOCK_TYPES.includes(value) || stock?.canRequest),
  );

  const shiftOptions = choices.map(({ id, name, startTime, endTime }) => ({
    value: id,
    label: `${name} · ${startTime}–${endTime}`,
  }));

  const requestClose = async () => {
    if (saving || asking.current) return;
    if (dirty) {
      asking.current = true;
      const confirmed = await confirmDiscard();
      asking.current = false;
      if (!confirmed) return;
    }
    onClose();
  };

  const openInventory = async () => {
    setChecking(true);
    const result = await apiRequest<{ inventory: MyInventoryView }>('/api/v1/app/inventory', 'GET');
    setChecking(false);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    const choices = inventoryChoices(result.inventory);
    // Một phiếu thì mở luôn; nhiều phiếu thì chọn ngay trong sheet này
    if (typeof choices !== 'string' && choices.length === 1) {
      onInventory(choices[0]!.source);
      return true;
    }
    setInventory(choices);
    return false;
  };

  const choose = async (next: RequestType) => {
    // Ô Kiểm kê bấm lại được: lần trước chưa VÀO CA, giờ có thể đã vào
    if (editing || checking || (next === type && next !== 'inventory')) return;
    if (dirty && !(await confirmDiscard())) return;
    form.resetFields();
    setFormDirty(false);
    setPicked([]);
    setNote('');
    if (next === 'inventory' && (await openInventory())) return;
    setType(next);
  };

  const sendRegistration = async () => {
    setSaving(true);
    const items = picked.map((id) => {
      const [date, shiftId] = id.split('|');
      return { date, shiftId };
    });
    const body = { items, ...(note.trim() ? { note: note.trim() } : {}) };
    const result = await apiRequest('/api/v1/app/shift-registrations', 'POST', body);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success('Đã gửi đăng ký');
    setPicked([]);
    setNote('');
    void loadRegistration();
    onSent();
  };

  // Pass ca: tải ca của tôi khi mở loại này, tải người nhận được khi chọn ca
  useEffect(() => {
    if (!open || type !== 'shift_pass') return;
    setPassable(null);
    void apiRequest<{ shifts: PassableShift[] }>('/api/v1/app/shift-pass', 'GET').then((result) => {
      if (result.ok) setPassable(result.shifts);
    });
  }, [open, type]);

  useEffect(() => {
    setCandidates(null);
    if (type !== 'shift_pass' || !slot) return;
    const [date, shiftId] = slot.split('|');
    const url = `/api/v1/app/shift-pass/candidates?date=${date}&shiftId=${shiftId}`;
    void apiRequest<{ candidates: Candidate[] }>(url, 'GET').then((result) => {
      if (result.ok) setCandidates(result.candidates);
      else toast.error(result.error);
    });
    form.setFieldValue('toEmployeeId', undefined);
  }, [slot, type, form, toast]);

  const submit = async () => {
    if (registering) {
      await sendRegistration();
      return;
    }
    const validated = (await form.validateFields().catch(() => null)) as Record<string, unknown> | null;
    if (!validated) return;
    const { slot: picked, ...rest } = validated;
    const values =
      type === 'shift_pass' && typeof picked === 'string'
        ? { ...rest, date: picked.split('|')[0], shiftId: picked.split('|')[1] }
        : validated;
    setSaving(true);
    const result = stocking
      ? await apiRequest('/api/v1/app/inventory/requests', 'POST', { type, ...values })
      : editing
        ? await apiRequest(`/api/v1/app/requests/${editing.id}`, 'PATCH', { type, ...values })
        : await apiRequest('/api/v1/app/requests', 'POST', { type, ...values });
    setSaving(false);
    if (result.ok) {
      toast.success(
        editing
          ? 'Đã sửa đơn'
          : type === 'shift_pass'
            ? 'Đã gửi, chờ người nhận đồng ý'
            : stocking
              ? 'Đã gửi đơn kho, chờ quản lý duyệt'
              : 'Đã gửi đơn',
      );
      onClose();
      onSent();
      return;
    }
    toast.error(result.error);
    form.setFields(
      Object.entries(result.fields ?? {}).map(([name, message]) => ({
        name: fieldPath(name),
        errors: [message],
      })),
    );
  };

  const submitLabel = registering
    ? picked.length > 0
      ? `Gửi đăng ký · ${picked.length} ca`
      : 'Gửi đăng ký'
    : editing
      ? 'Lưu đơn'
      : 'Gửi đơn';

  const removeRegistration = async (requestId: string, label: string) => {
    if (!(await confirmDiscard({ title: `Bỏ đăng ký ${label}?`, okText: 'Bỏ đăng ký' }))) return;
    const result = await apiRequest(`/api/v1/app/requests/${requestId}`, 'DELETE');
    if (!result.ok) toast.error(result.error);
    else toast.success('Đã bỏ đăng ký');
    void loadRegistration();
    onSent();
  };

  return (
    <Drawer
      open={open}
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
        // Kiểm kê gửi ở bảng đếm riêng, sheet này chỉ chọn phiếu
        counting ? null : (
          <Button
            block
            type="primary"
            size="large"
            shape="round"
            icon={<SendOutlined />}
            loading={saving}
            disabled={registering && (picked.length === 0 || !registration?.window.open)}
            onClick={() => void submit()}
          >
            {submitLabel}
          </Button>
        )
      }
      styles={{ footer: { padding: '12px 16px max(12px, env(safe-area-inset-bottom))' } }}
    >
      <span className={styles.sheetGrip} aria-hidden />
      <div className={styles.sheetHead}>
        <div>
          <h2 className={styles.sheetTitle}>{editing ? 'Sửa đơn' : 'Tạo đơn'}</h2>
          <p className={styles.muted}>
            {editing
              ? 'Sửa xong bấm Lưu, quản lý sẽ thấy nội dung mới'
              : type === 'shift_pass'
                ? 'Gửi tới đồng nghiệp nhận ca, họ đồng ý là lịch đổi'
                : counting
                  ? 'Đếm theo phiếu của vị trí ca đang làm'
                  : 'Gửi tới quản lý trực tiếp của bạn để duyệt'}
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

      <div className={styles.typeGrid} role="group" aria-label="Loại đơn">
        {types.map(({ value, label, icon, tone }) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            aria-busy={value === 'inventory' && checking}
            disabled={editing !== null && type !== value}
            className={`${styles.typeTile} ${type === value ? styles.typeActive : ''}`}
            onClick={() => void choose(value)}
          >
            <span className={`${styles.typeIcon} ${styles[`tone_${tone}`]}`}>{icon}</span>
            {label}
          </button>
        ))}
      </div>

      {registering && registration ? (
        <>
          <RegisterGrid
            view={registration}
            picked={picked}
            onRemove={(requestId, label) => void removeRegistration(requestId, label)}
            onToggle={(id) =>
              setPicked((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]))
            }
          />
          <label className={styles.fieldLabel} htmlFor="register-note">
            Ghi chú (không bắt buộc)
          </label>
          <Input
            id="register-note"
            size="large"
            maxLength={500}
            value={note}
            placeholder="VD: Thứ Tư em chỉ làm được ca chiều"
            onChange={(event) => setNote(event.target.value)}
          />
        </>
      ) : null}

      {counting && typeof inventory === 'string' ? (
        <div className={styles.guide} role="status">
          <strong>Chưa kiểm kê được</strong>
          <p>{inventory}</p>
        </div>
      ) : null}
      {counting && Array.isArray(inventory) ? (
        <>
          <p className={styles.muted}>Chọn phiếu cần kiểm. Mỗi phiếu đếm và gửi riêng.</p>
          <SheetPicker choices={inventory} onPick={onInventory} />
        </>
      ) : null}

      {registering || counting ? null : (
        <Form
          key={editing?.id ?? (preset ? `${preset.type}-${String(preset.values.date)}` : 'new')}
          form={form}
          layout="vertical"
          requiredMark={false}
          preserve={false}
          initialValues={
            editing
              ? formValuesOf(editing)
              : { leaveType: 'annual', when: 'after', kind: 'late', ...preset?.values }
          }
          onValuesChange={() => setFormDirty(true)}
        >
          {type === 'leave' ? (
            <>
              {balance ? (
                <Typography.Paragraph strong>
                  Phép năm còn lại {formatDecimal(balance.remaining)}/{balance.total} ngày
                </Typography.Paragraph>
              ) : null}
              <Form.Item label="Loại nghỉ" name="leaveType" rules={required}>
                <Select options={LEAVE_TYPES} />
              </Form.Item>
              <Form.Item label="Từ ngày" name="fromDate" rules={required}>
                <Input type="date" />
              </Form.Item>
              <Form.Item label="Đến ngày" name="toDate" rules={required}>
                <Input type="date" />
              </Form.Item>
            </>
          ) : null}

          {type === 'forgot' ? (
            <>
              <Form.Item label="Ngày" name="date" rules={required}>
                <Input type="date" />
              </Form.Item>
              <Form.Item label="Ca" name="shiftId" rules={required}>
                <Select placeholder="Chọn ca" options={shiftOptions} />
              </Form.Item>
              <Form.Item label="Giờ vào thực tế" name="inTime" extra="Chỉ cần điền giờ bị thiếu.">
                <Input type="time" />
              </Form.Item>
              <Form.Item label="Giờ ra thực tế" name="outTime">
                <Input type="time" />
              </Form.Item>
            </>
          ) : null}

          {type === 'overtime' ? (
            <>
              <Form.Item label="Ngày" name="date" rules={required}>
                <Input type="date" />
              </Form.Item>
              <Form.Item label="Làm thêm" name="when" rules={required}>
                <Radio.Group
                  options={[
                    { value: 'before', label: 'Trước ca' },
                    { value: 'after', label: 'Sau ca' },
                  ]}
                />
              </Form.Item>
              <Form.Item label="Từ giờ" name="from" rules={required}>
                <Input type="time" />
              </Form.Item>
              <Form.Item label="Đến giờ" name="to" rules={required}>
                <Input type="time" />
              </Form.Item>
            </>
          ) : null}

          {type === 'late_early' ? (
            <>
              <Form.Item label="Bạn xin" name="kind" rules={required}>
                <Radio.Group
                  options={[
                    { value: 'late', label: 'Đi trễ' },
                    { value: 'early', label: 'Về sớm' },
                  ]}
                />
              </Form.Item>
              <Form.Item label="Ngày" name="date" rules={required}>
                <Input type="date" />
              </Form.Item>
              <Form.Item label="Số phút" name="minutes" rules={required}>
                <InputNumber min={1} max={MAX_LATE_MINUTES} style={{ width: '100%' }} />
              </Form.Item>
              <Form.Item
                label="Ca"
                name="shiftId"
                initialValue=""
                extra="Đơn được duyệt thì số phút này không tính muộn."
              >
                <Select options={[{ value: '', label: 'Cả ngày' }, ...shiftOptions]} />
              </Form.Item>
            </>
          ) : null}

          {type === 'shift_pass' ? (
            <>
              <Form.Item
                label="Ca của bạn"
                name="slot"
                rules={required}
                extra="Ca đã xếp trong 14 ngày tới, chưa bắt đầu."
              >
                <Select
                  placeholder={passable?.length === 0 ? 'Bạn chưa có ca nào để pass' : 'Chọn ca'}
                  loading={passable === null}
                  options={(passable ?? []).map((shift) => ({
                    value: `${shift.date}|${shift.shiftId}`,
                    label: `${formatDayLabel(shift.date)} · ${shift.shiftName} ${shift.startTime}–${shift.endTime}${shift.positionName ? ` · ${shift.positionName}` : ''}`,
                  }))}
                />
              </Form.Item>
              <Form.Item
                label="Pass cho"
                name="toEmployeeId"
                rules={required}
                extra="Người rảnh giờ đó và làm được vị trí của ca. Họ đồng ý thì lịch đổi ngay."
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  disabled={!slot}
                  loading={Boolean(slot) && candidates === null}
                  placeholder={
                    !slot
                      ? 'Chọn ca trước'
                      : candidates?.length === 0
                        ? 'Không có ai nhận được ca này'
                        : 'Chọn người'
                  }
                  options={(candidates ?? []).map(({ id, name, positionNames }) => ({
                    value: id,
                    label: positionNames.length > 0 ? `${name} · ${positionNames.join(', ')}` : name,
                  }))}
                />
              </Form.Item>
            </>
          ) : null}

          {type === 'shift_swap' ? (
            <>
              <Form.Item label="Ngày xin nghỉ" name="offDate" rules={required}>
                <Input type="date" />
              </Form.Item>
              <Form.Item label="Ca nghỉ" name="offShiftId" rules={required}>
                <Select placeholder="Chọn ca" options={shiftOptions} />
              </Form.Item>
              <Form.Item label="Ngày làm bù" name="workDate" rules={required}>
                <Input type="date" />
              </Form.Item>
              <Form.Item
                label="Ca làm bù"
                name="workShiftId"
                rules={required}
                extra="Nghỉ một ngày theo lịch và đi làm bù vào ngày khác."
              >
                <Select placeholder="Chọn ca" options={shiftOptions} />
              </Form.Item>
            </>
          ) : null}

          {stocking && stock ? (
            <>
              <p className={styles.muted}>
                {type === 'nhap_kho'
                  ? 'Hàng mới mua về, chưa mở: ghi theo đơn vị kho.'
                  : 'Lấy hàng chưa mở ra quầy để dùng: kho giảm, quầy tăng theo đơn vị quầy.'}
              </p>
              <Form.List name="lines" initialValue={[{}]}>
                {(fields, { add, remove }) => (
                  <>
                    {fields.map(({ key, name }) => {
                      const line = stockLines?.[name];
                      const item = stock.items.find(({ id }) => id === line?.itemId);
                      const moved =
                        type === 'lay_tu_kho' && item && typeof line?.quantity === 'number'
                          ? `Quầy nhận ${formatDecimal(toCounter(line.quantity, item.perUnit ?? 1))} ${item.counterUnit ?? item.unit}`
                          : undefined;
                      return (
                        <div key={key} className={styles.stockLine}>
                          <Form.Item
                            name={[name, 'itemId']}
                            rules={required}
                            label={`Nguyên liệu ${name + 1}`}
                            className={styles.stockItem}
                          >
                            <Select
                              showSearch
                              optionFilterProp="label"
                              placeholder="Chọn nguyên liệu"
                              options={stock.items.map(({ id, name: label, unit, quantity }) => ({
                                value: id,
                                label: `${label} · kho ${formatDecimal(quantity)} ${unit}`,
                              }))}
                            />
                          </Form.Item>
                          <Form.Item
                            name={[name, 'quantity']}
                            rules={required}
                            label="Số lượng"
                            extra={moved}
                            className={styles.stockQuantity}
                          >
                            <InputNumber
                              min={0.01}
                              max={MAX_QUANTITY}
                              decimalSeparator=","
                              inputMode="decimal"
                              addonAfter={item?.unit}
                              style={{ width: '100%' }}
                            />
                          </Form.Item>
                          {fields.length > 1 ? (
                            <Button
                              aria-label={`Bỏ nguyên liệu ${name + 1}`}
                              icon={<DeleteOutlined />}
                              onClick={() => remove(name)}
                              className={styles.stockRemove}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                    <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({})}>
                      Thêm nguyên liệu
                    </Button>
                  </>
                )}
              </Form.List>
              <Form.Item label="Ghi chú (không bắt buộc)" name="note" style={{ marginTop: 16 }}>
                <Input.TextArea rows={2} maxLength={200} placeholder="VD: Nhận hàng của nhà cung cấp A" />
              </Form.Item>
            </>
          ) : (
            <Form.Item
              label={type === 'overtime' ? 'Việc cần làm thêm' : 'Lý do'}
              name="reason"
              rules={required}
            >
              <Input.TextArea rows={3} maxLength={500} />
            </Form.Item>
          )}
        </Form>
      )}
    </Drawer>
  );
}
