import { z } from 'zod';
import { notFound } from '@/lib/api/errors';
import { ok } from '@/lib/api/server';
import { withAuth } from '@/lib/auth/guard';
import { uploadCashPhoto } from '@/lib/services/cash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/app/cash/photos — gửi một ảnh phiếu POS (multipart: `file`, `closingId` khi sửa sổ ở tab
 * Tôi). Trả `id` để gửi kèm lúc chốt hoặc sửa sổ.
 */
export const POST = withAuth({ kind: 'app' }, async (ctx, request) => {
  const form = await request.formData().catch(() => new FormData());
  const closingId = form.get('closingId');
  if (closingId !== null && !z.string().uuid().safeParse(closingId).success) throw notFound('sổ chốt ca');
  const photo = await uploadCashPhoto(ctx, closingId as string | null, form.get('file'));
  return ok({ photo }, 201);
});
