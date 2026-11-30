import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getServerEnv } from '@/lib/env';
import { IMAGE_TYPES, type ImageType } from '@/lib/domain/image';
import type { FileStore } from './index';

/** Route phát file local theo link có hạn, thay cho link ký của Supabase. */
export const LOCAL_FILE_ROUTE = '/api/internal/files';

/** Khoá ký link suy từ DATABASE_URL: chỉ dùng ở máy local, ổn định giữa các lần khởi động. */
const signingKey = () => createHash('sha256').update(`local-files:${getServerEnv().DATABASE_URL}`).digest();
const signature = (file: string, expires: number) =>
  createHmac('sha256', signingKey()).update(`${file}\n${expires}`).digest('base64url');

/** Đường dẫn tuyệt đối trong thư mục bucket; chặn `..` thoát ra ngoài. */
function resolveIn(root: string, file: string): string {
  const full = path.resolve(root, file);
  if (!full.startsWith(root + path.sep)) throw new Error('Đường dẫn file không hợp lệ');
  return full;
}

export function localStore(root: string, bucket: string): FileStore {
  const dir = path.join(root, bucket);
  return {
    async put(file, bytes) {
      const full = resolveIn(dir, file);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, bytes, { flag: 'wx' });
    },

    async remove(paths) {
      await Promise.all(paths.map((file) => rm(resolveIn(dir, file), { force: true })));
    },

    async signedUrls(paths, seconds) {
      const expires = Math.floor(Date.now() / 1000) + seconds;
      return new Map(
        paths.map((file) => {
          const key = `${bucket}/${file}`;
          const query = new URLSearchParams({ f: key, e: String(expires), s: signature(key, expires) });
          return [file, `${LOCAL_FILE_ROUTE}?${query}`] as const;
        }),
      );
    },
  };
}

const TYPE_OF_EXTENSION = Object.fromEntries(
  Object.entries(IMAGE_TYPES).map(([type, extension]) => [extension, type as ImageType]),
);

/** Đọc file theo link đã ký; sai chữ ký, hết hạn hay không có file thì null. */
export async function readSignedLocal(root: string, params: URLSearchParams, now: Date = new Date()) {
  const file = params.get('f') ?? '';
  const expires = Number(params.get('e'));
  const given = Buffer.from(params.get('s') ?? '');
  const expected = Buffer.from(signature(file, expires));
  if (!Number.isInteger(expires) || expires < now.getTime() / 1000) return null;
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const type = TYPE_OF_EXTENSION[path.extname(file).slice(1)];
  if (!type) return null;
  try {
    return { bytes: await readFile(resolveIn(root, file)), type };
  } catch {
    return null;
  }
}
