import { ok, routeId, type IdRoute } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { deleteMyInventoryRequest } from '@/lib/services/inventory-stock';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** DELETE /api/v1/app/inventory/requests/:id — xoá đơn kho còn chờ trong 10 phút đầu. */
export const DELETE = withAuth<IdRoute>({ kind: 'app' }, async (ctx, _request, route) => {
  await deleteMyInventoryRequest(ctx, await routeId(route, 'đơn kho'));
  return ok({});
});
