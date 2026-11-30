import { ok, parseBody, routeId, type IdRoute } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { ADMIN_ONLY } from '@/lib/auth/roles';
import { reviewCash } from '@/lib/services/cash';
import { cashReviewSchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/cash-closings/:id/review — xác nhận (khoá) hoặc yêu cầu sửa sổ đã chốt. */
export const POST = withAuth<IdRoute>({ roles: ADMIN_ONLY }, async (ctx, request, route) => {
  const id = await routeId(route, 'sổ chốt ca');
  await reviewCash(ctx, id, await parseBody(request, cashReviewSchema));
  return ok({});
});
