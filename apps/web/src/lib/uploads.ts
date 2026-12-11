import "server-only";

import { randomBytes } from "node:crypto";
import { FORM_ARCHIVE, FORM_MEDIA, type FormFileKind } from "@shelby/core/site";
import { countRecentEmsMedia, registerEmsMedia } from "@shelby/db/site";
import { getDb } from "./db";
import { getStorage } from "./media";

export type UploadTicket =
  { ok: true; key: string; url: string; contentType: string } | { ok: false; message: string };

/** Сколько файлов и байт человек может загрузить за сутки: защита бакета, не норма формы. */
const DAILY_UPLOADS = 2000;
const DAILY_BYTES = 3 * 1024 ** 3;

/**
 * Подписанная ссылка на загрузку фото, видео или архива в бакет: проверяются тип и размер, суточный лимит
 * файлов и объёма (3 ГБ).
 * Файл записан за владельцем (ems_media): прикрепить его потом может только он.
 */
export async function issueMediaUpload(
  ownerId: string,
  kind: FormFileKind,
  file: { type: string; size: number },
): Promise<UploadTicket> {
  const rules = kind === "archive" ? FORM_ARCHIVE : FORM_MEDIA[kind];
  const ext = rules.types[file.type];
  if (!ext) return { ok: false, message: `Формат не подходит: ${rules.label}.` };
  if (!Number.isInteger(file.size) || file.size <= 0 || file.size > rules.maxBytes)
    return { ok: false, message: `Файл слишком большой: ${rules.label}.` };
  const storage = getStorage();
  if (!storage) return { ok: false, message: "Хранилище файлов не настроено (S3_* в apps/web/.env)." };
  const recent = await countRecentEmsMedia(getDb(), ownerId);
  if (recent.files >= DAILY_UPLOADS || recent.bytes + file.size > DAILY_BYTES)
    return {
      ok: false,
      message: "Слишком много файлов за сутки. Попробуйте завтра или напишите в поддержку.",
    };
  const key = `forms/${randomBytes(12).toString("hex")}.${ext}`;
  await registerEmsMedia(getDb(), { key, ownerId, kind, mime: file.type, size: file.size });
  return { ok: true, key, url: await storage.uploadUrl(key, file.type, file.size), contentType: file.type };
}
