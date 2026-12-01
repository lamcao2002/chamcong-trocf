'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Drawer, Empty, Flex, Grid, Input, InputNumber, Tabs, Tag, Typography } from 'antd';
import { CheckOutlined, RollbackOutlined } from '@ant-design/icons';
import { PhotoList } from '@/components/common/PhotoList';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { DENOMINATIONS, PHOTO_RETENTION_MONTHS } from '@/lib/domain/cash';
import { vietnamToday } from '@/lib/domain/date';
import { formatClock, formatDate, formatMoney, formatNumber } from '@/lib/format';
import type { CashClosingView, CashListView } from '@/lib/services/cash';
import { themeCssVars, tokens } from '@/lib/theme/tokens';
import styles from './cash.module.css';

const STATUS: Record<CashClosingView['status'], { label: string; color: string }> = {
  received: { label: 'Đang trong ca', color: 'processing' },
  submitted: { label: 'Chờ xác nhận', color: 'default' },
  confirmed: { label: 'Đã xác nhận', color: 'success' },
  returned: { label: 'Yêu cầu sửa', color: 'warning' },
};

/** "09:05 03/11" theo giờ Việt Nam. */
const moment = (iso: string) => `${formatClock(iso)} ${formatDate(vietnamToday(new Date(iso))).slice(0, 5)}`;

const signedMoney = (value: number) => (value > 0 ? `+${formatMoney(value)}` : formatMoney(value));

function DiffTag({ diff }: { diff: number | null }) {
  if (diff === null) return null;
  return diff === 0 ? <Tag color="success">Khớp</Tag> : <Tag color="error">Lệch {signedMoney(diff)}</Tag>;
}

/** Nhãn trạng thái: sổ khớp tự xác nhận, sổ nhận két từ hôm trước mà chưa chốt là bỏ dở. */
function statusOf(row: CashClosingView) {
  if (row.autoConfirmed) return { label: 'Tự xác nhận', color: 'success' };
  if (row.status === 'received' && row.date < vietnamToday())
    return { label: 'Bỏ dở, chưa chốt', color: 'error' };
  return STATUS[row.status];
}

/** Đối chiếu giao ca: lệch đỏ, ca trước chưa chốt thì chưa so được. */
function HandoverTag({ row }: { row: CashClosingView }) {
  if (row.openingCheck === 'mismatch')
    return <Tag color="error">Lệch giao ca {signedMoney(row.openingDiff!)}</Tag>;
  if (row.openingCheck === 'pending') return <Tag color="warning">Chưa đối chiếu giao ca</Tag>;
  return null;
}

type Tab = 'closings' | 'envelopes';

type CashPanelProps = { cash: CashListView; initialTab: Tab };

/** Trang Sổ chốt ca của Quản trị viên: sổ theo khoảng ngày (xác nhận, yêu cầu sửa) và phong bì. */
export function CashPanel({ cash, initialTab }: CashPanelProps) {
  const router = useRouter();
  const toast = useToast();
  const desktop = Grid.useBreakpoint().lg ?? false;
  const [tab, setTab] = useState<Tab>(initialTab);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [posting, setPosting] = useState(false);
  /** Sửa đầu ca nhân viên nhập nhầm: số mới và lý do. */
  const [fix, setFix] = useState<{ opening: number | null; note: string } | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const { closings, envelopes } = cash;
  const open = closings.find(({ id }) => id === openId) ?? null;

  const closed = closings.filter(({ closedAt }) => closedAt !== null);
  const sum = (pick: (row: CashClosingView) => number | null) =>
    closed.reduce((total, row) => total + (pick(row) ?? 0), 0);
  const waiting = closings.filter(({ status }) => status === 'submitted').length;
  const envelopeTotal = envelopes.waiting.reduce((total, { amount }) => total + amount, 0);

  const range = (patch: { from?: string; to?: string }) => {
    const next = new URLSearchParams({ from: cash.from, to: cash.to, ...patch });
    startRefresh(() => router.push(`?${next}`));
  };
  const refresh = () => startRefresh(() => router.refresh());

  const review = async (decision: 'confirm' | 'return') => {
    if (!open) return;
    if (decision === 'return' && !note.trim()) {
      toast.error('Ghi rõ cần sửa gì');
      return;
    }
    setPosting(true);
    const result = await apiRequest(`/api/v1/cash-closings/${open.id}/review`, 'POST', {
      decision,
      note: note.trim() || null,
    });
    setPosting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(decision === 'confirm' ? 'Đã xác nhận sổ' : 'Đã yêu cầu sửa, báo cho người chốt');
    setOpenId(null);
    setNote('');
    refresh();
  };

  const saveOpening = async () => {
    if (!open || !fix) return;
    if (fix.opening === null || !fix.note.trim()) {
      toast.error('Nhập đầu ca đúng và lý do sửa');
      return;
    }
    setPosting(true);
    const result = await apiRequest(`/api/v1/cash-closings/${open.id}/opening`, 'PATCH', {
      opening: fix.opening,
      note: fix.note.trim(),
    });
    setPosting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success('Đã sửa đầu ca');
    setFix(null);
    refresh();
  };

  const collect = async (id: string) => {
    const result = await apiRequest(`/api/v1/cash-closings/${id}/envelope`, 'POST');
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success('Đã ghi nhận thu phong bì');
    refresh();
  };

  const closingsTab = (
    <>
      <div className={styles.filters}>
        <Input
          type="date"
          aria-label="Từ ngày"
          value={cash.from}
          onChange={(event) => event.target.value && range({ from: event.target.value })}
          style={{ flex: '1 1 140px', maxWidth: 170 }}
        />
        <Input
          type="date"
          aria-label="Đến ngày"
          value={cash.to}
          onChange={(event) => event.target.value && range({ to: event.target.value })}
          style={{ flex: '1 1 140px', maxWidth: 170 }}
        />
      </div>
      <dl className={styles.totals} aria-label="Tổng của khoảng ngày">
        <div>
          <dt>Tiền mặt</dt>
          <dd>{formatMoney(sum((row) => row.cashRevenue))}</dd>
        </div>
        <div>
          <dt>Chuyển khoản</dt>
          <dd>{formatMoney(sum((row) => row.transferRevenue))}</dd>
        </div>
        <div>
          <dt>Chi</dt>
          <dd>{formatMoney(sum((row) => row.expenseTotal))}</dd>
        </div>
        <div>
          <dt>Tổng lệch</dt>
          <dd className={sum((row) => row.diff) === 0 ? undefined : styles.diffOff}>
            {signedMoney(sum((row) => row.diff))}
          </dd>
        </div>
      </dl>
      {closings.length === 0 ? (
        <Empty description="Chưa có sổ chốt ca trong khoảng này" />
      ) : (
        <ul className={styles.list}>
          {closings.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className={styles.row}
                aria-label={`Sổ ${row.shiftName} ${formatDate(row.date)}, ${statusOf(row).label}`}
                onClick={() => setOpenId(row.id)}
              >
                <span className={styles.rowMain}>
                  <span>
                    <strong>
                      {row.shiftName} · {formatDate(row.date)}
                    </strong>
                  </span>
                  <span className={styles.muted}>
                    Nhận két: {row.receiverName ?? 'Người đã bị xoá'}
                    {row.closedAt ? ` · Chốt: ${row.closerName ?? 'Người đã bị xoá'}` : ''}
                  </span>
                  {row.counted !== null ? (
                    <span>
                      Tiền mặt {formatMoney(row.cashRevenue ?? 0)} · Tổng thực {formatMoney(row.counted)}
                      {row.envelope > 0 ? ` · Phong bì ${formatMoney(row.envelope)}` : ''}
                    </span>
                  ) : null}
                </span>
                <span className={styles.rowSide}>
                  <Tag color={statusOf(row).color}>{statusOf(row).label}</Tag>
                  <DiffTag diff={row.diff} />
                  <HandoverTag row={row} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  const envelopesTab = (
    <>
      <p>
        Đang cất: <strong>{formatMoney(envelopeTotal)}</strong> ({envelopes.waiting.length} phong bì)
      </p>
      {envelopes.waiting.length === 0 ? (
        <Empty description="Không có phong bì nào đang cất" />
      ) : (
        <ul className={styles.list} aria-label="Phong bì đang cất">
          {envelopes.waiting.map((row) => (
            <li key={row.id} className={styles.row}>
              <span className={styles.rowMain}>
                <strong>{formatMoney(row.amount)}</strong>
                <span className={styles.muted}>
                  {row.shiftName} · {formatDate(row.date)} · {row.closerName ?? 'Người đã bị xoá'} cất
                </span>
              </span>
              <Button disabled={refreshing} onClick={() => void collect(row.id)}>
                Đã thu
              </Button>
            </li>
          ))}
        </ul>
      )}
      {envelopes.collected.length > 0 ? (
        <>
          <Typography.Title level={5} style={{ marginTop: 16 }}>
            Đã thu gần đây
          </Typography.Title>
          <ul className={styles.list}>
            {envelopes.collected.map((row) => (
              <li key={row.id} className={styles.row}>
                <span className={styles.rowMain}>
                  <span>{formatMoney(row.amount)}</span>
                  <span className={styles.muted}>
                    {row.shiftName} · {formatDate(row.date)} · {row.collectorName ?? 'Người đã bị xoá'} thu
                    lúc {row.collectedAt ? moment(row.collectedAt) : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );

  return (
    <Card style={{ boxShadow: tokens.shadowCard }}>
      <Tabs
        activeKey={tab}
        onChange={(key) => {
          setTab(key as Tab);
          const next = new URLSearchParams(window.location.search);
          if (key === 'envelopes') next.set('tab', 'phong-bi');
          else next.delete('tab');
          window.history.replaceState(window.history.state, '', `?${next}`);
        }}
        items={[
          {
            key: 'closings',
            label: waiting > 0 ? `Sổ (${waiting} chờ)` : 'Sổ',
            children: closingsTab,
          },
          {
            key: 'envelopes',
            label: envelopes.waiting.length > 0 ? `Phong bì (${envelopes.waiting.length})` : 'Phong bì',
            children: envelopesTab,
          },
        ]}
      />

      <Drawer
        open={open !== null}
        title={open ? `${open.shiftName} · ${formatDate(open.date)}` : ''}
        placement={desktop ? 'right' : 'bottom'}
        width={desktop ? Math.max(tokens.formDrawerWidth, 560) : '100%'}
        height="100%"
        destroyOnHidden
        rootStyle={themeCssVars()}
        onClose={() => {
          setOpenId(null);
          setNote('');
          setFix(null);
        }}
        footer={
          open?.status === 'submitted' ? (
            <Flex justify="flex-end" gap={8}>
              <Button
                icon={<RollbackOutlined />}
                loading={posting}
                disabled={refreshing}
                onClick={() => void review('return')}
              >
                Yêu cầu sửa
              </Button>
              <Button
                type="primary"
                icon={<CheckOutlined />}
                loading={posting}
                disabled={refreshing}
                onClick={() => void review('confirm')}
              >
                Xác nhận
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
                <Tag color={statusOf(open).color}>{statusOf(open).label}</Tag> <DiffTag diff={open.diff} />
              </dd>
              <dt>Nhận két</dt>
              <dd>
                {open.receiverName ?? 'Người đã bị xoá'} lúc {moment(open.receivedAt)}
              </dd>
              <dt>Đầu ca</dt>
              <dd>
                {formatMoney(open.opening)}{' '}
                {fix ? null : (
                  <Button
                    size="small"
                    type="link"
                    onClick={() => setFix({ opening: open.opening, note: '' })}
                  >
                    Sửa đầu ca
                  </Button>
                )}
                {open.openingCheck === 'mismatch' ? (
                  <div className={styles.diffOff}>
                    {open.previous
                      ? `${open.previous.shiftName} ${formatDate(open.previous.date).slice(0, 5)}`
                      : 'Sổ trước'}{' '}
                    để lại {formatMoney(open.openingExpected!)}, lệch giao ca {signedMoney(open.openingDiff!)}
                  </div>
                ) : open.openingCheck === 'match' ? (
                  <div className={styles.muted}>Khớp với tiền ca trước để lại</div>
                ) : open.openingCheck === 'pending' ? (
                  <div className={styles.muted}>Chưa đối chiếu: ca trước chưa chốt két</div>
                ) : null}
                {open.openingNote ? <div className={styles.muted}>Lý do: {open.openingNote}</div> : null}
                {fix ? (
                  <div className={styles.openingFix}>
                    <InputNumber<number>
                      min={0}
                      precision={0}
                      aria-label="Đầu ca đúng"
                      value={fix.opening}
                      formatter={(value) =>
                        value === undefined || String(value) === '' ? '' : formatNumber(Number(value))
                      }
                      parser={(text) => Number((text ?? '').replace(/\D/g, ''))}
                      addonAfter="đ"
                      onChange={(value) =>
                        setFix({ ...fix, opening: typeof value === 'number' ? value : null })
                      }
                      style={{ width: '100%' }}
                    />
                    <Input.TextArea
                      rows={2}
                      maxLength={300}
                      aria-label="Lý do sửa đầu ca"
                      placeholder="Lý do sửa (bắt buộc)"
                      value={fix.note}
                      onChange={(event) => setFix({ ...fix, note: event.target.value })}
                    />
                    <Flex gap={8}>
                      <Button onClick={() => setFix(null)}>Thôi</Button>
                      <Button type="primary" loading={posting} onClick={() => void saveOpening()}>
                        Lưu đầu ca
                      </Button>
                    </Flex>
                  </div>
                ) : null}
              </dd>
              {open.closedAt ? (
                <>
                  <dt>Chốt két</dt>
                  <dd>
                    {open.closerName ?? 'Người đã bị xoá'} lúc {moment(open.closedAt)}
                  </dd>
                  <dt>Tiền mặt</dt>
                  <dd>{formatMoney(open.cashRevenue ?? 0)}</dd>
                  <dt>Chuyển khoản</dt>
                  <dd>{formatMoney(open.transferRevenue ?? 0)}</dd>
                  <dt>Chi</dt>
                  <dd>
                    {formatMoney(open.expenseTotal ?? 0)}
                    {open.expenses.map((row) => (
                      <div key={row.id} className={styles.muted}>
                        {formatMoney(row.amount)} · {row.reason}
                      </div>
                    ))}
                  </dd>
                  <dt>Tổng</dt>
                  <dd>{formatMoney(open.expected ?? 0)}</dd>
                  <dt>Tổng thực</dt>
                  <dd>
                    <strong>{formatMoney(open.counted ?? 0)}</strong>
                  </dd>
                  <dt>Phong bì</dt>
                  <dd>
                    {formatMoney(open.envelope)}
                    {open.envelope > 0 ? (
                      <span className={styles.muted}>
                        {' '}
                        ·{' '}
                        {open.envelopeCollectedAt ? `đã thu ${moment(open.envelopeCollectedAt)}` : 'đang cất'}
                      </span>
                    ) : null}
                  </dd>
                  <dt>Còn lại</dt>
                  <dd>{formatMoney(open.remaining ?? 0)}</dd>
                  <dt>Ảnh POS</dt>
                  <dd>
                    <PhotoList
                      photos={open.photos}
                      expired={open.photosExpired}
                      count={open.photoCount}
                      alt="Ảnh phiếu POS"
                      retentionMonths={PHOTO_RETENTION_MONTHS}
                    />
                  </dd>
                  {open.note ? (
                    <>
                      <dt>Ghi chú</dt>
                      <dd>{open.note}</dd>
                    </>
                  ) : null}
                  {open.reviewNote ? (
                    <>
                      <dt>Quản trị ghi</dt>
                      <dd>{open.reviewNote}</dd>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <dt>Chốt két</dt>
                  <dd className={styles.muted}>Chưa chốt</dd>
                </>
              )}
            </dl>
            {open.closedAt ? (
              <div className={styles.tableScroll}>
                <table className={styles.lines}>
                  <thead>
                    <tr>
                      <th scope="col">Mệnh giá</th>
                      <th scope="col" className={styles.num}>
                        Số tờ
                      </th>
                      <th scope="col" className={styles.num}>
                        Thành tiền
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {DENOMINATIONS.map((value) => {
                      const notes = open.counts[value] ?? 0;
                      return (
                        <tr key={value}>
                          <td>{formatNumber(value)}</td>
                          <td className={styles.num}>{notes || '—'}</td>
                          <td className={styles.num}>{notes ? formatNumber(value * notes) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
            {open.status === 'submitted' ? (
              <div style={{ marginTop: 16 }}>
                <Typography.Text strong>Ghi chú cho người chốt</Typography.Text>
                <Input.TextArea
                  rows={2}
                  maxLength={500}
                  value={note}
                  aria-label="Ghi chú cho người chốt"
                  placeholder="Bắt buộc khi yêu cầu sửa"
                  onChange={(event) => setNote(event.target.value)}
                  style={{ marginTop: 6 }}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </Drawer>
    </Card>
  );
}
