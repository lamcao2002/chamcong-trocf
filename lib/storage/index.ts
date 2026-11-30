import 'server-only';
import path from 'node:path';
import { ApiError } from '@/lib/api/errors';
import { getServerEnv } from '@/lib/env';
import { localStore } from './local';
import { supabaseStore } from './supabase';

/**
 * Nơi lưu file (ảnh). Staging, production dùng Supabase Storage, bucket private; máy local và CI
 * không có Supabase thì lưu vào thư mục, để test API và Playwright chạy được trên CSDL tạm.
 */
export type FileStore = {
  /** Ghi file mới; đường dẫn đã có thì lỗi, không ghi đè. */
  put(path: string, bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<void>;
  /** Xoá file; file không còn thì bỏ qua. */
  remove(paths: readonly string[]): Promise<void>;
  /** Link xem có hạn; file không lấy được link thì không có trong Map. */
  signedUrls(paths: readonly string[], seconds: number): Promise<Map<string, string>>;
};

/** Bucket private của ảnh phiếu POS ở sổ chốt ca; phải tạo sẵn trên project Supabase. */
export const CASH_PHOTO_BUCKET = 'cash-photos';
/** Link xem ảnh hết hạn sau 10 phút. */
export const SIGNED_URL_SECONDS = 600;

/** Máy local không đặt Supabase thì lưu vào thư mục; ngoài local bắt buộc có Supabase. */
export function usesLocalFiles(): boolean {
  const env = getServerEnv();
  return !(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) && env.APP_ENV === 'local';
}

export function localRoot(): string {
  return path.resolve(getServerEnv().STORAGE_DIR ?? path.join(process.cwd(), '.storage'));
}

export function fileStore(bucket: string): FileStore {
  const env = getServerEnv();
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, bucket);
  }
  if (usesLocalFiles()) return localStore(localRoot(), bucket);
  throw new ApiError(503, 'Hệ thống chưa cấu hình nơi lưu ảnh, báo Quản trị viên');
}
