import "server-only";

import { Storage, storageConfigFromEnv } from "@shelby/core/storage";

/**
 * Картинки режима ✎ — в том же бакете S3, что и бэкапы бота семьи, в папке `site/` (решено 2026-12-04).
 * Бакет закрыт: сайт отдаёт картинку через /media/…, перенаправляя на временную подписанную ссылку.
 */
let storage: Storage | null | undefined;

export function getStorage(): Storage | null {
  if (storage === undefined) {
    const config = storageConfigFromEnv(process.env);
    storage = config ? new Storage(config) : null;
  }
  return storage;
}

export const mediaEnabled = () => getStorage() !== null;

export const MEDIA_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
