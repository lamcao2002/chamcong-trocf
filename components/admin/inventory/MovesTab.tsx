'use client';

import { useEffect, useState } from 'react';
import { Empty, Input, Select, Skeleton, Tag } from 'antd';
import { useToast } from '@/components/common/useToast';
import { apiRequest } from '@/lib/api/client';
import { vietnamToday } from '@/lib/domain/date';
import { INVENTORY_MOVE_LABELS, isMismatch } from '@/lib/domain/inventory';
import { formatClock, formatDate, formatDecimal } from '@/lib/format';
import type { InventoryListView } from '@/lib/services/inventory';
import type { InventoryMoveView } from '@/lib/services/inventory-stock';
import styles from './inventory.module.css';

type MoveType = keyof typeof INVENTORY_MOVE_LABELS;

const TYPE_COLORS: Record<MoveType, string> = {
  nhap_kho: 'success',
  lay_tu_kho: 'processing',
  kiem_kho: 'warning',
  kiem_quay: 'default',
  sua_danh_muc: 'purple',
};

/** "09:05 03/11" theo giờ Việt Nam. */
const moment = (iso: string) => `${formatClock(iso)} ${formatDate(vietnamToday(new Date(iso))).slice(0, 5)}`;

const signed = (value: number) => (value > 0 ? `+${formatDecimal(value)}` : formatDecimal(value));

/** "Kho −2 hộp → 6 · Quầy +2.000 ml → 2.450": phần nào không đổi thì bỏ. */
function changeText(move: InventoryMoveView) {
  const unit = move.unit ?? '';
  const parts = [];
  if (isMismatch(0, move.stockDelta)) {
    const place = move.kind === 'nguyen_lieu' ? 'Kho ' : '';
    parts.push(`${place}${signed(move.stockDelta)} ${unit} → ${formatDecimal(move.stockAfter)}`);
  }
  if (isMismatch(0, move.counterDelta) && move.counterAfter !== null) {
    const counterUnit = move.counterUnit ?? unit;
    parts.push(`Quầy ${signed(move.counterDelta)} ${counterUnit} → ${formatDecimal(move.counterAfter)}`);
  }
  return parts.join(' · ');
}

type Filters = { itemId?: string; type?: MoveType; from: string; to: string };

/** Lịch sử biến động kho, quầy: mỗi lần số của một món đổi, kèm ai làm và số sau khi đổi. */
export function MovesTab({ list }: { list: InventoryListView }) {
  const toast = useToast();
  const [filters, setFilters] = useState<Filters>({ from: '', to: '' });
  const [moves, setMoves] = useState<InventoryMoveView[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setMoves(null);
    const params = new URLSearchParams(
      Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])),
    );
    void apiRequest<{ moves: InventoryMoveView[] }>(`/api/v1/inventory/moves?${params}`, 'GET').then(
      (result) => {
        if (cancelled) return;
        if (result.ok) setMoves(result.moves);
        else toast.error(result.error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [filters, toast]);

  const set = (patch: Partial<Filters>) => setFilters((current) => ({ ...current, ...patch }));

  return (
    <>
      <div className={styles.filters}>
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Mọi món"
          aria-label="Lọc theo món"
          value={filters.itemId}
          onChange={(itemId?: string) => set({ itemId })}
          options={list.items.map(({ id, name }) => ({ value: id, label: name }))}
          style={{ flex: '1 1 160px', maxWidth: 220 }}
        />
        <Select
          allowClear
          placeholder="Mọi loại"
          aria-label="Lọc theo loại"
          value={filters.type}
          onChange={(type?: MoveType) => set({ type })}
          options={(Object.keys(INVENTORY_MOVE_LABELS) as MoveType[]).map((value) => ({
            value,
            label: INVENTORY_MOVE_LABELS[value],
          }))}
          style={{ flex: '1 1 140px', maxWidth: 180 }}
        />
        <Input
          type="date"
          aria-label="Từ ngày"
          value={filters.from}
          onChange={(event) => set({ from: event.target.value })}
          style={{ flex: '1 1 140px', maxWidth: 170 }}
        />
        <Input
          type="date"
          aria-label="Đến ngày"
          value={filters.to}
          onChange={(event) => set({ to: event.target.value })}
          style={{ flex: '1 1 140px', maxWidth: 170 }}
        />
      </div>

      {moves === null ? (
        <Skeleton active paragraph={{ rows: 5 }} title={false} />
      ) : moves.length === 0 ? (
        <Empty description="Chưa có biến động nào khớp bộ lọc" />
      ) : (
        <ul className={styles.list} aria-label="Lịch sử biến động">
          {moves.map((move) => (
            <li key={move.id} className={styles.moveRow}>
              <span className={styles.rowMain}>
                <span>
                  <strong>{move.itemName}</strong>{' '}
                  <Tag color={TYPE_COLORS[move.type]}>{INVENTORY_MOVE_LABELS[move.type]}</Tag>
                </span>
                <span>{changeText(move)}</span>
                <span className={styles.muted}>
                  {moment(move.createdAt)} · {move.byName ?? 'Người đã bị xoá'}
                  {move.note ? ` · ${move.note}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
