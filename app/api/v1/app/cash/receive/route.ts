import { ok, parseBody } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { receiveCash } from '@/lib/services/cash';
import { cashReceiveSchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/app/cash/receive — nhận két đầu ca; đếm khác sổ trước thì gửi số đếm và lý do. */
export const POST = withAuth({ kind: 'app' }, async (ctx, request) =>
  ok({ closing: await receiveCash(ctx, await parseBody(request, cashReceiveSchema)) }, 201),
);
