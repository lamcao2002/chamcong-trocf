import { ok } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { getMyCash } from '@/lib/services/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/app/cash — két tiền của ca đang làm và sổ chốt liền trước (chỉ Pha chế). */
export const GET = withAuth({ kind: 'app' }, async (ctx) => ok({ cash: await getMyCash(ctx) }));
