import { ok } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { MANAGERS } from '@/lib/auth/roles';
import { listInventoryMoves } from '@/lib/services/inventory-stock';
import { inventoryMovesQuerySchema } from '@/lib/validation/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/inventory/moves?itemId=&type=&from=&to= — lịch sử biến động kho, quầy. */
export const GET = withAuth({ roles: MANAGERS }, async (ctx, request) => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  return ok({ moves: await listInventoryMoves(ctx, inventoryMovesQuerySchema.parse(params)) });
});
