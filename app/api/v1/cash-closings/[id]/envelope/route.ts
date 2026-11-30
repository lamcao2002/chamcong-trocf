import { ok, routeId, type IdRoute } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { ADMIN_ONLY } from '@/lib/auth/roles';
import { collectEnvelope } from '@/lib/services/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/cash-closings/:id/envelope — Quản trị viên đã thu phong bì của sổ này. */
export const POST = withAuth<IdRoute>({ roles: ADMIN_ONLY }, async (ctx, _request, route) => {
  await collectEnvelope(ctx, await routeId(route, 'sổ chốt ca'));
  return ok({});
});
