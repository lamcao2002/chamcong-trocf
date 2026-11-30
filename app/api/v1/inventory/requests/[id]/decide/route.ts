import { ok, parseBody, routeId, type IdRoute } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { MANAGERS } from '@/lib/auth/roles';
import { decideInventoryRequest } from '@/lib/services/inventory-stock';
import { decisionSchema } from '@/lib/validation/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/inventory/requests/:id/decide — duyệt thì đổi số kho, quầy; từ chối thì giữ nguyên. */
export const POST = withAuth<IdRoute>({ roles: MANAGERS }, async (ctx, request, route) => {
  const id = await routeId(route, 'đơn kho');
  await decideInventoryRequest(ctx, id, await parseBody(request, decisionSchema));
  return ok({});
});
