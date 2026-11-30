import { NextResponse } from 'next/server';
import { localRoot, usesLocalFiles } from '@/lib/storage';
import { readSignedLocal } from '@/lib/storage/local';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/internal/files?f=&e=&s= — ảnh lưu ở máy local, theo link có hạn. Có Supabase thì luôn 404. */
export async function GET(request: Request) {
  const file = usesLocalFiles()
    ? await readSignedLocal(localRoot(), new URL(request.url).searchParams)
    : null;
  if (!file) return NextResponse.json({ ok: false, error: 'Không tìm thấy ảnh' }, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      'content-type': file.type,
      'cache-control': 'private, max-age=600',
      'x-content-type-options': 'nosniff',
    },
  });
}
