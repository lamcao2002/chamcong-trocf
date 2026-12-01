import { ok, parseBody, routeId, type IdRoute } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { ADMIN_ONLY } from '@/lib/auth/roles';
import { updateOpening } from '@/lib/services/cash';
import { cashOpeningSchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PATCH /api/v1/cash-closings/:id/opening — Quản trị viên sửa đầu ca nhân viên nhập nhầm, ghi lý do. */
export const PATCH = withAuth<IdRoute>({ roles: ADMIN_ONLY }, async (ctx, request, route) => {
  const id = await routeId(route, 'sổ chốt ca');
  await updateOpening(ctx, id, await parseBody(request, cashOpeningSchema));
  return ok({});
});
