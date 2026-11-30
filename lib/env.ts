import { z } from 'zod';

/**
 * Biến môi trường phía server. Không import file này trong component client.
 *
 * - DATABASE_URL: chuỗi kết nối app dùng khi chạy. Với Supabase là Transaction pooler (cổng 6543).
 * - DATABASE_URL_DIRECT: kết nối trực tiếp (cổng 5432) cho migration; bỏ trống thì dùng DATABASE_URL.
 */
const postgresUrl = z
  .string()
  .trim()
  .refine((value) => /^postgres(ql)?:\/\//.test(value), {
    message: 'Phải là chuỗi kết nối PostgreSQL (postgres:// hoặc postgresql://)',
  });

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  DATABASE_URL: postgresUrl,
  DATABASE_URL_DIRECT: postgresUrl.optional(),
  APP_TIMEZONE: z.string().default('Asia/Ho_Chi_Minh'),
  /** Vercel Cron gửi kèm; bỏ trống thì route cron từ chối mọi lời gọi. */
  CRON_SECRET: z.string().min(16).optional(),
  /** Chỉ cho test chạy ở giờ bất kỳ: '1' là đợt đăng ký ca luôn mở. Bị bỏ qua ngoài APP_ENV=local. */
  REGISTRATION_ALWAYS_OPEN: z.enum(['0', '1']).optional(),
  /** Supabase Storage lưu ảnh; đặt cả hai thì dùng, bỏ trống thì máy local lưu vào STORAGE_DIR. */
  SUPABASE_URL: z.string().trim().url('Phải là URL của project Supabase').optional(),
  /** Khoá service role (hoặc secret key): chỉ ở server, không bao giờ gửi về trình duyệt. */
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(20).optional(),
  /** Thư mục lưu ảnh khi chạy local không có Supabase; mặc định `.storage` trong thư mục dự án. */
  STORAGE_DIR: z.string().trim().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Đọc và kiểm tra env; ném lỗi tiếng Việt liệt kê đủ các biến sai. */
export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  // Chuỗi rỗng coi như không đặt, để .env.example để trống không làm hỏng giá trị mặc định
  const cleaned = Object.fromEntries(
    Object.entries(raw).filter(([, value]) => value !== undefined && value !== ''),
  );
  const result = serverEnvSchema.safeParse(cleaned);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `- ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Biến môi trường không hợp lệ:\n${issues}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/** Env đã kiểm tra, đọc lười để `next build` không cần CSDL. */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** Chuỗi kết nối dùng cho migration: ưu tiên kết nối trực tiếp. */
export function migrationUrl(env: ServerEnv): string {
  return env.DATABASE_URL_DIRECT ?? env.DATABASE_URL;
}
