import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, or } from 'drizzle-orm';
import { ApiError } from '@/lib/api/errors';
import { writeAudit, type Tx } from '@/lib/audit';
import type { AuthContext } from '@/lib/auth/policy';
import { getDb } from '@/lib/db/client';
import { cashClosings, cashPhotos } from '@/lib/db/schema';
import { MAX_PHOTO_BYTES, MAX_PHOTOS, photoExpiryCutoff } from '@/lib/domain/cash';
import { IMAGE_TYPES, imageTypeOf, type ImageType } from '@/lib/domain/image';
import { CASH_PHOTO_BUCKET, fileStore, SIGNED_URL_SECONDS } from '@/lib/storage';
import { actorOf } from './actor';

type Reader = Pick<Tx, 'select'>;

/** Ảnh gửi lên chưa được sổ chọn: đủ cho vài lần gửi lại khi chốt lỗi, chặn gửi vô hạn. */
const MAX_PENDING = MAX_PHOTOS * 3;
/** Ảnh gửi lên mà không chốt sổ thì cron xoá sau chừng này giờ. */
const PENDING_HOURS = 24;
/** Mỗi lần cron xoá tối đa chừng này ảnh; còn thì để lần sau. */
const PURGE_BATCH = 500;
const HOUR_MS = 3_600_000;

const photoError = (message: string) => new ApiError(400, message, { photoIds: message });

export type PhotoFile = { bytes: Uint8Array<ArrayBuffer>; type: ImageType };

/** Đọc ảnh từ form và kiểm tra trước khi mở transaction: cỡ file và loại ảnh theo byte đầu. */
export async function readPhoto(file: FormDataEntryValue | null): Promise<PhotoFile> {
  if (!(file instanceof File) || file.size === 0) throw photoError('Chọn ảnh phiếu POS');
  if (file.size > MAX_PHOTO_BYTES) throw photoError('Ảnh quá lớn, chụp lại');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageTypeOf(bytes);
  if (!type) throw photoError('Chỉ nhận ảnh JPEG, PNG hoặc WebP');
  return { bytes, type };
}

/** Ghi ảnh của một sổ: thêm dòng rồi gửi file; gửi lỗi thì transaction huỷ dòng. */
export async function storePhoto(
  tx: Tx,
  ctx: AuthContext,
  closing: { id: string; companyId: string },
  photo: PhotoFile,
) {
  const pending = await tx
    .select({ id: cashPhotos.id })
    .from(cashPhotos)
    .where(
      and(eq(cashPhotos.closingId, closing.id), isNull(cashPhotos.attachedAt), isNull(cashPhotos.deletedAt)),
    );
  if (pending.length >= MAX_PENDING) {
    throw new ApiError(409, 'Đã gửi nhiều ảnh chưa dùng, chốt sổ rồi thử lại');
  }
  const id = randomUUID();
  const path = `${closing.companyId}/${closing.id}/${id}.${IMAGE_TYPES[photo.type]}`;
  const [row] = await tx
    .insert(cashPhotos)
    .values({
      id,
      companyId: closing.companyId,
      closingId: closing.id,
      path,
      size: photo.bytes.byteLength,
      uploadedBy: ctx.employee.id,
    })
    .returning();
  await writeAudit(tx, actorOf(ctx), {
    action: 'cash_photo.upload',
    entity: 'cash_closing',
    entityId: closing.id,
    after: row,
  });
  const store = fileStore(CASH_PHOTO_BUCKET);
  try {
    await store.put(path, photo.bytes, photo.type);
  } catch (error) {
    console.error('Gửi ảnh lỗi:', error instanceof Error ? error.message : error);
    throw new ApiError(502, 'Không gửi được ảnh, thử lại');
  }
  return { id };
}

/**
 * Sổ chốt hoặc sửa chọn đúng các ảnh này. Ảnh phải là ảnh còn lưu của sổ; ảnh của sổ không được chọn
 * thì gỡ ra, `discardDetached` xoá file sau khi transaction xong.
 */
export async function attachPhotos(tx: Tx, closingId: string, photoIds: readonly string[], now: Date) {
  const live = await tx
    .select({ id: cashPhotos.id })
    .from(cashPhotos)
    .where(and(eq(cashPhotos.closingId, closingId), isNull(cashPhotos.deletedAt)));
  const liveIds = new Set(live.map(({ id }) => id));
  if (photoIds.some((id) => !liveIds.has(id))) throw photoError('Ảnh không còn trên hệ thống, chụp lại');

  await tx
    .update(cashPhotos)
    .set({ attachedAt: now })
    .where(and(inArray(cashPhotos.id, [...photoIds]), isNull(cashPhotos.attachedAt)));
  const dropped = live.map(({ id }) => id).filter((id) => !photoIds.includes(id));
  if (dropped.length > 0) {
    await tx.update(cashPhotos).set({ attachedAt: null }).where(inArray(cashPhotos.id, dropped));
  }
}

/** Xoá file rồi đánh dấu dòng đã xoá; dòng giữ lại để biết sổ từng có ảnh. */
async function purge(rows: readonly { id: string; path: string }[]) {
  if (rows.length === 0) return;
  await fileStore(CASH_PHOTO_BUCKET).remove(rows.map(({ path }) => path));
  await getDb()
    .update(cashPhotos)
    .set({ deletedAt: new Date() })
    .where(
      inArray(
        cashPhotos.id,
        rows.map(({ id }) => id),
      ),
    );
}

/** Sổ bị huỷ thì dòng ảnh đã xoá theo sổ (cascade); xoá nốt file. Lỗi chỉ ghi log. */
export async function removePhotoFiles(paths: readonly string[]) {
  if (paths.length === 0) return;
  try {
    await fileStore(CASH_PHOTO_BUCKET).remove([...paths]);
  } catch (error) {
    console.error('Xoá ảnh của sổ huỷ lỗi:', error instanceof Error ? error.message : error);
  }
}

/**
 * Sau khi chốt hoặc sửa sổ: xoá ảnh sổ không chọn (gửi trước lúc chốt đó). Lỗi chỉ ghi log, cron dọn lại
 * ảnh chưa gắn sau một ngày.
 */
export async function discardDetached(closingId: string, before: Date) {
  try {
    const rows = await getDb()
      .select({ id: cashPhotos.id, path: cashPhotos.path })
      .from(cashPhotos)
      .where(
        and(
          eq(cashPhotos.closingId, closingId),
          isNull(cashPhotos.attachedAt),
          isNull(cashPhotos.deletedAt),
          lte(cashPhotos.createdAt, before),
        ),
      );
    await purge(rows);
  } catch (error) {
    console.error('Xoá ảnh không dùng lỗi:', error instanceof Error ? error.message : error);
  }
}

/** Cron: xoá ảnh của sổ chốt quá 3 tháng, và ảnh gửi lên mà không sổ nào chọn sau một ngày. */
export async function purgeExpiredCashPhotos(now: Date = new Date()) {
  const db = getDb();
  const rows = await db
    .select({ id: cashPhotos.id, path: cashPhotos.path, companyId: cashPhotos.companyId })
    .from(cashPhotos)
    .innerJoin(cashClosings, eq(cashClosings.id, cashPhotos.closingId))
    .where(
      and(
        isNull(cashPhotos.deletedAt),
        or(
          and(isNotNull(cashPhotos.attachedAt), lt(cashClosings.closedAt, photoExpiryCutoff(now))),
          and(
            isNull(cashPhotos.attachedAt),
            lt(cashPhotos.createdAt, new Date(now.getTime() - PENDING_HOURS * HOUR_MS)),
          ),
        ),
      ),
    )
    .orderBy(asc(cashPhotos.createdAt))
    .limit(PURGE_BATCH);
  await purge(rows);

  const byCompany = new Map<string, typeof rows>();
  for (const row of rows) byCompany.set(row.companyId, [...(byCompany.get(row.companyId) ?? []), row]);
  if (byCompany.size > 0) {
    await db.transaction(async (tx) => {
      for (const [companyId, photos] of byCompany) {
        await writeAudit(
          tx,
          { companyId, actorId: null },
          {
            action: 'cash_photo.expire',
            entity: 'cash_photo',
            after: { count: photos.length, ids: photos.map(({ id }) => id) },
          },
        );
      }
    });
  }
  return { photos: rows.length };
}

export type PhotoView = {
  /** Ảnh còn lưu kèm link xem 10 phút; null là người xem không được thấy ảnh của sổ này. */
  photos: { id: string; url: string | null }[] | null;
  /** Ảnh đã bị cron xoá vì quá hạn lưu. */
  photosExpired: boolean;
};

/** Ảnh đã gắn của các sổ; chỉ lấy link cho sổ người xem được thấy ảnh. Lỗi lấy link thì url null. */
export async function photoViews(
  db: Reader,
  closingIds: readonly string[],
  visible: (closingId: string) => boolean,
): Promise<(closingId: string) => PhotoView> {
  const rows =
    closingIds.length === 0
      ? []
      : await db
          .select()
          .from(cashPhotos)
          .where(and(inArray(cashPhotos.closingId, [...closingIds]), isNotNull(cashPhotos.attachedAt)))
          .orderBy(asc(cashPhotos.createdAt));
  const shown = rows.filter((row) => !row.deletedAt && visible(row.closingId));
  let urls = new Map<string, string>();
  if (shown.length > 0) {
    try {
      urls = await fileStore(CASH_PHOTO_BUCKET).signedUrls(
        shown.map(({ path }) => path),
        SIGNED_URL_SECONDS,
      );
    } catch (error) {
      console.error('Lấy link ảnh lỗi:', error instanceof Error ? error.message : error);
    }
  }
  return (closingId) => ({
    photos: visible(closingId)
      ? shown
          .filter((row) => row.closingId === closingId)
          .map(({ id, path }) => ({ id, url: urls.get(path) ?? null }))
      : null,
    photosExpired: rows.some((row) => row.closingId === closingId && row.deletedAt !== null),
  });
}
