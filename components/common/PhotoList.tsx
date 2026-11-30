'use client';

import { Image } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import styles from './PhotoList.module.css';

export type StoredPhoto = { id: string; url: string | null };

type PhotoListProps = {
  /** null là người xem không được thấy ảnh. */
  photos: StoredPhoto[] | null;
  /** Ảnh đã xoá theo hạn lưu. */
  expired: boolean;
  /** Số ảnh ghi ở sổ; sổ chốt trước khi có nơi lưu chỉ có số này. */
  count: number;
  alt: string;
  retentionMonths: number;
};

/** Ảnh đã lưu, bấm để phóng to; link xem có hạn nên ảnh không tải được thì báo tải lại trang. */
export function PhotoList({ photos, expired, count, alt, retentionMonths }: PhotoListProps) {
  if (photos === null) return null;
  if (photos.length === 0) {
    const text = expired
      ? `Ảnh đã xoá theo hạn lưu ${retentionMonths} tháng.`
      : count > 0
        ? `${count} ảnh chụp trước khi có nơi lưu, không xem được.`
        : 'Không có ảnh.';
    return <p className={styles.note}>{text}</p>;
  }
  return (
    <Image.PreviewGroup>
      <div className={styles.list}>
        {photos.map(({ id, url }, index) =>
          url ? (
            <Image
              key={id}
              src={url}
              alt={`${alt} ${index + 1}`}
              width={88}
              height={88}
              className={styles.thumb}
            />
          ) : (
            <span key={id} className={styles.missing} title="Không tải được ảnh, tải lại trang">
              <PictureOutlined />
              Tải lại trang
            </span>
          ),
        )}
      </div>
    </Image.PreviewGroup>
  );
}
