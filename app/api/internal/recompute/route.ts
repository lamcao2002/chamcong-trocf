import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { purgeExpiredCashPhotos } from '@/lib/services/cash-photos';
import { recomputeRecentDays } from '@/lib/services/recompute';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/internal/recompute — Vercel Cron gọi 00:30 giờ Việt Nam, gửi kèm `CRON_SECRET`. Tính lại
 * ngày công, rồi xoá ảnh sổ chốt ca quá hạn lưu; xoá ảnh lỗi thì lần sau làm lại.
 */
export async function GET(request: Request) {
  const secret = getServerEnv().CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'Không có quyền' }, { status: 401 });
  }
  const result = await recomputeRecentDays();
  const photos = await purgeExpiredCashPhotos().catch((error: unknown) => {
    console.error('Xoá ảnh quá hạn lỗi:', error instanceof Error ? error.message : error);
    return { photos: null };
  });
  const failed = result.failed > 0 || photos.photos === null;
  return NextResponse.json({ ok: !failed, ...result, ...photos }, { status: failed ? 500 : 200 });
}
