import { ok, parseBody } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { cancelReceive, receiveCash } from '@/lib/services/cash';
import { cashReceiveSchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/app/cash/receive — nhận két đầu ca, đếm mù. `outcome`: `received` (201), `recount` (lệch,
 * đếm lại) hoặc `mismatch` (lệch đủ lượt, gửi lại `acceptMismatch` kèm lý do).
 */
export const POST = withAuth({ kind: 'app' }, async (ctx, request) => {
  const result = await receiveCash(ctx, await parseBody(request, cashReceiveSchema));
  return ok(result, result.outcome === 'received' ? 201 : 200);
});

/** DELETE /api/v1/app/cash/receive — người nhận huỷ nhận két khi chưa chốt, trong 10 phút. */
export const DELETE = withAuth({ kind: 'app' }, async (ctx) => {
  await cancelReceive(ctx);
  return ok({});
});
