import { describe, expect, it } from 'vitest';
import { fitWithin, imageTypeOf } from './image';

const bytes = (...values: number[]) => new Uint8Array(values);

describe('imageTypeOf', () => {
  it('nhận JPEG, PNG, WebP theo byte đầu', () => {
    expect(imageTypeOf(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(imageTypeOf(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(imageTypeOf(webp)).toBe('image/webp');
  });

  it('từ chối file khác dù đặt tên .jpg', () => {
    expect(imageTypeOf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(imageTypeOf(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt '))).toBeNull();
    expect(imageTypeOf(bytes())).toBeNull();
  });
});

describe('fitWithin', () => {
  it('thu cạnh dài về đúng giới hạn, giữ tỉ lệ', () => {
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
  });

  it('ảnh nhỏ hơn giữ nguyên', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});
