import type { Metadata } from 'next';
import { AdminPage } from '@/components/admin/AdminPage';
import { InventoryPanel, type InventoryTab } from '@/components/admin/inventory/InventoryPanel';
import { requireAdminPage } from '@/lib/auth/guard';
import { listInventory, listInventoryReports } from '@/lib/services/inventory';
import { listInventoryRequests } from '@/lib/services/inventory-stock';

export const metadata: Metadata = { title: 'Kiểm kê' };

const TABS: Record<string, InventoryTab> = {
  'don-kho': 'requests',
  'lich-su': 'moves',
  phieu: 'sheets',
  'danh-muc': 'catalog',
};

type InventoryPageProps = {
  searchParams: Promise<{ tab?: string }>;
};

export default async function InventoryPage({ searchParams }: InventoryPageProps) {
  const ctx = await requireAdminPage('inventory');
  const [list, reports, requests, { tab }] = await Promise.all([
    listInventory(ctx),
    listInventoryReports(ctx),
    listInventoryRequests(ctx),
    searchParams,
  ]);

  return (
    <AdminPage
      title="Kiểm kê"
      subtitle="Kho, quầy của nguyên liệu, đơn kho, lịch sử biến động và báo cáo kiểm kê của nhân viên"
    >
      <InventoryPanel
        initialTab={TABS[tab ?? ''] ?? 'reports'}
        list={list}
        reports={reports}
        requests={requests}
      />
    </AdminPage>
  );
}
