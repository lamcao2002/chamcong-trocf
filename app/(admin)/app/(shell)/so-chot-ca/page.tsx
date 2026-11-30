import type { Metadata } from 'next';
import { AdminPage } from '@/components/admin/AdminPage';
import { CashPanel } from '@/components/admin/cash/CashPanel';
import { requireAdminPage } from '@/lib/auth/guard';
import { listCashClosings } from '@/lib/services/cash';
import { cashListQuerySchema } from '@/lib/validation/cash';

export const metadata: Metadata = { title: 'Sổ chốt ca' };

type CashPageProps = {
  searchParams: Promise<{ from?: string; to?: string; tab?: string }>;
};

export default async function CashPage({ searchParams }: CashPageProps) {
  const ctx = await requireAdminPage('cash');
  const params = await searchParams;
  const cash = await listCashClosings(ctx, cashListQuerySchema.parse(params));

  return (
    <AdminPage title="Sổ chốt ca" subtitle="Két tiền ở quầy theo từng ca và phong bì đang cất">
      <CashPanel cash={cash} initialTab={params.tab === 'phong-bi' ? 'envelopes' : 'closings'} />
    </AdminPage>
  );
}
