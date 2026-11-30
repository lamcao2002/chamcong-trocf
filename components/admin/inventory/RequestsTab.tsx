'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Drawer,
  Empty,
  Flex,
  Form,
  Grid,
  Input,
  InputNumber,
  Radio,
  Segmented,
  Select,
  Tag,
  Typography,
} from 'antd';
import { CheckOutlined, CloseOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { FormDrawer } from '@/components/common/FormDrawer';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { vietnamToday } from '@/lib/domain/date';
import {
  INVENTORY_REQUEST_LABELS,
  MAX_QUANTITY,
  toCounter,
  type InventoryRequestType,
} from '@/lib/domain/inventory';
import { formatClock, formatDate, formatDecimal } from '@/lib/format';
import type { InventoryListView } from '@/lib/services/inventory';
import type { InventoryRequestView } from '@/lib/services/inventory-stock';
import { themeCssVars, tokens } from '@/lib/theme/tokens';
import styles from './inventory.module.css';

type Status = 'all' | InventoryRequestView['status'];

const STATUS_LABELS: Record<InventoryRequestView['status'], string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
};

const STATUS_COLORS: Record<InventoryRequestView['status'], string> = {
  pending: 'default',
  approved: 'success',
  rejected: 'error',
};

/** "09:05 03/11" theo giờ Việt Nam. */
const moment = (iso: string) => `${formatClock(iso)} ${formatDate(vietnamToday(new Date(iso))).slice(0, 5)}`;

/** "Sữa tươi 2 hộp → quầy 2.000 ml". */
function lineText(type: InventoryRequestType, line: InventoryRequestView['lines'][number]) {
  const stock = `${line.name} ${formatDecimal(line.quantity)} ${line.unit}`;
  if (type === 'nhap_kho') return stock;
  return `${stock} → quầy ${formatDecimal(toCounter(line.quantity, line.perUnit))} ${line.counterUnit}`;
}

type Draft = { type: InventoryRequestType; note?: string; lines: { itemId?: string; quantity?: number }[] };

type RequestsTabProps = { requests: InventoryRequestView[]; list: InventoryListView };

/** Đơn kho: đơn của pha chế chờ duyệt đứng đầu; quản lý tạo đơn thì ghi luôn. */
export function RequestsTab({ requests, list }: RequestsTabProps) {
  const router = useRouter();
  const toast = useToast();
  const desktop = Grid.useBreakpoint().lg ?? false;
  const [status, setStatus] = useState<Status>(
    requests.some((row) => row.status === 'pending') ? 'pending' : 'all',
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [posting, setPosting] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [form] = Form.useForm();
  const type = Form.useWatch('type', form) as InventoryRequestType | undefined;
  const lines = Form.useWatch('lines', form) as Draft['lines'] | undefined;

  const ingredients = list.items.filter(({ kind }) => kind === 'nguyen_lieu');
  const count = (value: Status) =>
    value === 'all' ? requests.length : requests.filter((row) => row.status === value).length;
  const statusOptions = (['pending', 'approved', 'rejected', 'all'] as const).map((value) => ({
    value,
    label: `${value === 'all' ? 'Tất cả' : STATUS_LABELS[value]} (${count(value)})`,
  }));
  const visible = useMemo(
    () => requests.filter((row) => status === 'all' || row.status === status),
    [requests, status],
  );
  const open = requests.find(({ id }) => id === openId) ?? null;

  const refresh = () => startRefresh(() => router.refresh());

  const decide = async (decision: 'approve' | 'reject') => {
    if (!open) return;
    setPosting(true);
    const result = await apiRequest(`/api/v1/inventory/requests/${open.id}/decide`, 'POST', {
      decision,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    setPosting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      decision === 'approve' ? 'Đã duyệt, số kho, quầy đã cập nhật' : 'Đã từ chối, giữ nguyên số',
    );
    setOpenId(null);
    setNote('');
    refresh();
  };

  const startCreate = () => {
    form.resetFields();
    form.setFieldsValue({ type: 'nhap_kho', lines: [{}] });
    setDirty(false);
    setCreating(true);
  };

  const create = async () => {
    const values = (await form.validateFields().catch(() => null)) as Draft | null;
    if (!values) return;
    setPosting(true);
    const result = await apiRequest('/api/v1/inventory/requests', 'POST', {
      type: values.type,
      note: values.note?.trim() || null,
      lines: values.lines,
    });
    setPosting(false);
    if (!result.ok) {
      toast.error(result.error);
      form.setFields(
        Object.entries(result.fields ?? {}).map(([name, message]) => ({
          name: name.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)),
          errors: [message],
        })),
      );
      return;
    }
    toast.success(`Đã ${INVENTORY_REQUEST_LABELS[values.type].toLowerCase()}, số đã cập nhật`);
    setCreating(false);
    refresh();
  };

  return (
    <>
      <div className={styles.filters}>
        <Button type="primary" icon={<PlusOutlined />} onClick={startCreate}>
          Tạo đơn kho
        </Button>
        {desktop ? (
          <Segmented<Status> value={status} onChange={setStatus} options={statusOptions} />
        ) : (
          <Select<Status>
            aria-label="Lọc theo trạng thái"
            value={status}
            onChange={setStatus}
            options={statusOptions}
            style={{ flex: '1 1 150px' }}
          />
        )}
      </div>
      <p className={styles.muted}>
        Nhập kho cộng số ở kho; lấy từ kho trừ kho và cộng quầy theo hệ số của món. Đơn của nhân viên Pha chế
        chờ duyệt mới đổi số; đơn quản lý tạo ghi luôn.
      </p>

      {visible.length === 0 ? (
        <Empty description={requests.length === 0 ? 'Chưa có đơn kho nào' : 'Không có đơn khớp bộ lọc'} />
      ) : (
        <ul className={styles.list}>
          {visible.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className={styles.row}
                aria-label={`${INVENTORY_REQUEST_LABELS[row.type]} của ${row.employeeName}, ${STATUS_LABELS[row.status]}`}
                onClick={() => setOpenId(row.id)}
              >
                <span className={styles.rowMain}>
                  <span>
                    <strong>{INVENTORY_REQUEST_LABELS[row.type]}</strong>
                    <span className={styles.muted}> · {row.employeeName}</span>
                  </span>
                  <span>{row.lines.map((line) => lineText(row.type, line)).join(', ')}</span>
                  <span className={styles.muted}>
                    Gửi {moment(row.createdAt)}
                    {row.note ? ` · ${row.note}` : ''}
                  </span>
                </span>
                <span className={styles.rowSide}>
                  <Tag color={STATUS_COLORS[row.status]}>{STATUS_LABELS[row.status]}</Tag>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Drawer
        open={open !== null}
        title={open ? `${INVENTORY_REQUEST_LABELS[open.type]} · ${open.employeeName}` : ''}
        placement={desktop ? 'right' : 'bottom'}
        width={desktop ? tokens.formDrawerWidth : '100%'}
        height="100%"
        destroyOnHidden
        rootStyle={themeCssVars()}
        onClose={() => {
          setOpenId(null);
          setNote('');
        }}
        footer={
          open?.status === 'pending' ? (
            <Flex justify="flex-end" gap={8}>
              <Button
                danger
                icon={<CloseOutlined />}
                loading={posting}
                disabled={refreshing}
                onClick={() => void decide('reject')}
              >
                Từ chối
              </Button>
              <Button
                type="primary"
                icon={<CheckOutlined />}
                loading={posting}
                disabled={refreshing}
                onClick={() => void decide('approve')}
              >
                Duyệt, cập nhật số
              </Button>
            </Flex>
          ) : null
        }
        styles={{ footer: { paddingBottom: 'max(12px, env(safe-area-inset-bottom))' } }}
      >
        {open ? (
          <>
            <dl className={styles.detail}>
              <dt>Trạng thái</dt>
              <dd>
                <Tag color={STATUS_COLORS[open.status]}>{STATUS_LABELS[open.status]}</Tag>
              </dd>
              <dt>Gửi lúc</dt>
              <dd>{moment(open.createdAt)}</dd>
              {open.status !== 'pending' ? (
                <>
                  <dt>Xử lý</dt>
                  <dd>
                    {open.deciderName ?? 'Người đã bị xoá'}
                    {open.decidedAt ? ` lúc ${moment(open.decidedAt)}` : ''}
                  </dd>
                </>
              ) : null}
              {open.note ? (
                <>
                  <dt>Ghi chú</dt>
                  <dd>{open.note}</dd>
                </>
              ) : null}
              {open.decisionNote ? (
                <>
                  <dt>Quản lý ghi</dt>
                  <dd>{open.decisionNote}</dd>
                </>
              ) : null}
            </dl>
            <ul className={styles.requestLines}>
              {open.lines.map((line) => (
                <li key={line.id}>{lineText(open.type, line)}</li>
              ))}
            </ul>
            {open.status === 'pending' ? (
              <div style={{ marginTop: 16 }}>
                <Typography.Text strong>Ghi chú cho nhân viên (không bắt buộc)</Typography.Text>
                <Input.TextArea
                  rows={2}
                  maxLength={500}
                  value={note}
                  aria-label="Ghi chú cho nhân viên"
                  onChange={(event) => setNote(event.target.value)}
                  style={{ marginTop: 6 }}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </Drawer>

      <FormDrawer
        open={creating}
        title="Tạo đơn kho"
        dirty={dirty}
        saving={posting}
        submitLabel="Ghi đơn"
        onClose={() => setCreating(false)}
        onSubmit={() => void create()}
      >
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onValuesChange={() => setDirty(true)}
          style={themeCssVars()}
        >
          <Form.Item label="Loại" name="type">
            <Radio.Group
              optionType="button"
              options={(['nhap_kho', 'lay_tu_kho'] as const).map((value) => ({
                value,
                label: INVENTORY_REQUEST_LABELS[value],
              }))}
            />
          </Form.Item>
          <Form.List name="lines">
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name }) => {
                  const line = lines?.[name];
                  const item = ingredients.find(({ id }) => id === line?.itemId);
                  const moved =
                    type === 'lay_tu_kho' && item && typeof line?.quantity === 'number'
                      ? `Quầy nhận ${formatDecimal(toCounter(line.quantity, item.perUnit ?? 1))} ${item.counterUnit ?? item.unit}`
                      : undefined;
                  return (
                    <Flex key={key} gap={8} align="flex-start" wrap>
                      <Form.Item
                        name={[name, 'itemId']}
                        label={`Nguyên liệu ${name + 1}`}
                        rules={[{ required: true, message: 'Chọn nguyên liệu' }]}
                        style={{ flex: '2 1 200px' }}
                      >
                        <Select
                          showSearch
                          optionFilterProp="label"
                          placeholder="Chọn nguyên liệu"
                          options={ingredients.map(({ id, name: label, quantity, unit }) => ({
                            value: id,
                            label: `${label} · kho ${formatDecimal(quantity)} ${unit}`,
                          }))}
                        />
                      </Form.Item>
                      <Form.Item
                        name={[name, 'quantity']}
                        label="Số lượng"
                        extra={moved}
                        rules={[{ required: true, message: 'Nhập số lượng' }]}
                        style={{ flex: '1 1 120px' }}
                      >
                        <InputNumber
                          min={0.01}
                          max={MAX_QUANTITY}
                          decimalSeparator=","
                          addonAfter={item?.unit}
                          style={{ width: '100%' }}
                        />
                      </Form.Item>
                      {fields.length > 1 ? (
                        <Button
                          aria-label={`Bỏ nguyên liệu ${name + 1}`}
                          icon={<DeleteOutlined />}
                          onClick={() => remove(name)}
                          style={{ marginTop: 30 }}
                        />
                      ) : null}
                    </Flex>
                  );
                })}
                <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({})}>
                  Thêm nguyên liệu
                </Button>
              </>
            )}
          </Form.List>
          <Form.Item label="Ghi chú (không bắt buộc)" name="note" style={{ marginTop: 16 }}>
            <Input.TextArea rows={2} maxLength={200} />
          </Form.Item>
        </Form>
        {ingredients.length === 0 ? (
          <Typography.Paragraph type="secondary">
            Danh mục chưa có nguyên liệu. Thêm nguyên liệu ở tab Danh mục trước.
          </Typography.Paragraph>
        ) : null}
      </FormDrawer>
    </>
  );
}
