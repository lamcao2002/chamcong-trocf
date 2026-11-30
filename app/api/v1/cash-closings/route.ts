import { ok } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { ADMIN_ONLY } from '@/lib/auth/roles';
import { listCashClosings } from '@/lib/services/cash';
import { cashListQuerySchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/cash-closings?from=&to= — sổ chốt ca theo khoảng ngày và các phong bì (chỉ Quản trị viên). */
export const GET = withAuth({ roles: ADMIN_ONLY }, async (ctx, request) => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  return ok({ cash: await listCashClosings(ctx, cashListQuerySchema.parse(params)) });
});
