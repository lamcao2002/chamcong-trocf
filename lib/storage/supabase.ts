import 'server-only';
import type { FileStore } from './index';

/** Supabase Storage xoá tối đa chừng này file mỗi lần gọi. */
const REMOVE_BATCH = 1000;
const TIMEOUT_MS = 15_000;

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/**
 * Gọi thẳng REST API của Supabase Storage bằng khoá service role, không cần thư viện supabase-js.
 * Khoá chỉ dùng ở server; trình duyệt chỉ nhận link xem có hạn.
 */
export function supabaseStore(url: string, key: string, bucket: string): FileStore {
  const base = `${url.replace(/\/+$/, '')}/storage/v1`;
  const headers = { apikey: key, authorization: `Bearer ${key}` };

  const call = async (input: string, init: RequestInit) => {
    const response = await fetch(`${base}${input}`, {
      ...init,
      headers: { ...headers, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Supabase Storage ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
    return response;
  };

  return {
    async put(path, bytes, contentType) {
      await call(`/object/${bucket}/${encodePath(path)}`, {
        method: 'POST',
        headers: { 'content-type': contentType, 'x-upsert': 'false', 'cache-control': 'max-age=3600' },
        body: bytes,
      });
    },

    async remove(paths) {
      for (let start = 0; start < paths.length; start += REMOVE_BATCH) {
        await call(`/object/${bucket}`, {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prefixes: paths.slice(start, start + REMOVE_BATCH) }),
        });
      }
    },

    async signedUrls(paths, seconds) {
      if (paths.length === 0) return new Map();
      const response = await call(`/object/sign/${bucket}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expiresIn: seconds, paths }),
      });
      const signed = (await response.json()) as { path: string | null; signedURL: string | null }[];
      return new Map(
        signed.flatMap(({ path, signedURL }) =>
          path && signedURL ? [[path, `${base}${signedURL}`] as const] : [],
        ),
      );
    },
  };
}
