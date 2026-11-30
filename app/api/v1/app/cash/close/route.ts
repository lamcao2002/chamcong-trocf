import { ok, parseBody } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { closeCash } from '@/lib/services/cash';
import { cashCloseSchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/app/cash/close — chốt két cuối ca; gửi lại trong 10 phút là sửa. */
export const POST = withAuth({ kind: 'app' }, async (ctx, request) =>
  ok({ closing: await closeCash(ctx, await parseBody(request, cashCloseSchema)) }),
);
