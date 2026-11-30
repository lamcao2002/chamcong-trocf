import { PHOTO_MAX_SIDE, PHOTO_QUALITY } from '@/lib/domain/cash';
import { fitWithin } from '@/lib/domain/image';

/**
 * Nén ảnh trên điện thoại trước khi gửi: xoay theo EXIF, thu cạnh dài về 1600 px, JPEG chất lượng 0,7.
 * Ảnh 3–4 MB còn khoảng 200 KB mà chữ trên phiếu POS vẫn đọc rõ; vẽ lại canvas cũng bỏ luôn vị trí GPS.
 */
export async function compressPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { width, height } = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_SIDE);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Không nén được ảnh'))),
      'image/jpeg',
      PHOTO_QUALITY,
    ),
  );
}
