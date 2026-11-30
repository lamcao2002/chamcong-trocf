import { ok, parseBody, routeId, type IdRoute } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { updateMyCash } from '@/lib/services/cash';
import { cashCloseSchema } from '@/lib/validation/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PATCH /api/v1/app/cash/closings/:id — người chốt sửa sổ bị yêu cầu sửa, hoặc trong 10 phút đầu. */
export const PATCH = withAuth<IdRoute>({ kind: 'app' }, async (ctx, request, route) => {
  const id = await routeId(route, 'sổ chốt ca');
  return ok({ closing: await updateMyCash(ctx, id, await parseBody(request, cashCloseSchema)) });
});
