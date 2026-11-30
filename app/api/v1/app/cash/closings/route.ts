import { ok } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { listMyCash } from '@/lib/services/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/app/cash/closings — sổ chốt ca tôi nhận két hoặc chốt két. */
export const GET = withAuth({ kind: 'app' }, async (ctx) => ok({ closings: await listMyCash(ctx) }));
