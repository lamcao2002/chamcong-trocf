import { ok, parseBody } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import {
  createInventoryRequest,
  listMyInventoryRequests,
  myStockOptions,
} from '@/lib/services/inventory-stock';
import { inventoryRequestSchema } from '@/lib/validation/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/app/inventory/requests — đơn kho gần đây của tôi, có được gửi đơn kho không và nguyên liệu để chọn. */
export const GET = withAuth({ kind: 'app' }, async (ctx) => {
  const [requests, options] = await Promise.all([listMyInventoryRequests(ctx), myStockOptions(ctx)]);
  return ok({ requests, ...options });
});

/** POST /api/v1/app/inventory/requests — nhân viên Pha chế gửi đơn kho, chờ quản lý duyệt. */
export const POST = withAuth({ kind: 'app' }, async (ctx, request) =>
  ok(
    {
      request: await createInventoryRequest(ctx, await parseBody(request, inventoryRequestSchema), {
        direct: false,
      }),
    },
    201,
  ),
);
