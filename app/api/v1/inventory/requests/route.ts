import { ok, parseBody } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { MANAGERS } from '@/lib/auth/roles';
import { createInventoryRequest, listInventoryRequests } from '@/lib/services/inventory-stock';
import { inventoryRequestSchema } from '@/lib/validation/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/inventory/requests — đơn kho chờ duyệt và đã xử lý gần đây. */
export const GET = withAuth({ roles: MANAGERS }, async (ctx) =>
  ok({ requests: await listInventoryRequests(ctx) }),
);

/** POST /api/v1/inventory/requests — quản lý nhập kho, lấy từ kho: ghi luôn, không chờ duyệt. */
export const POST = withAuth({ roles: MANAGERS }, async (ctx, request) =>
  ok(
    {
      request: await createInventoryRequest(ctx, await parseBody(request, inventoryRequestSchema), {
        direct: true,
      }),
    },
    201,
  ),
);
