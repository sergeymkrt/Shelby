"use server";

import { randomBytes } from "node:crypto";
import { checkDocMeta, cleanFileName, DOC_FILES, DOC_LIMITS } from "@shelby/core/site";
import {
  addEmsDocVersion,
  countRecentEmsMedia,
  createEmsDoc,
  deleteEmsDoc,
  getEmsDoc,
  publishEmsDoc,
  registerEmsMedia,
  updateEmsDocMeta,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { canDeleteDoc, canEditDoc, canPublishDocs } from "./docs";
import { getStorage } from "./media";
import { getViewer } from "./viewer";

export type DocResult = { ok: true; message: string; id?: number } | { ok: false; message: string };
export type DocUploadTicket =
  { ok: true; key: string; url: string; contentType: string } | { ok: false; message: string };

/** Загруженный файл, который браузер передаёт обратно: ключ из билета, имя, тип и размер. */
export interface UploadedDocFile {
  key: string;
  name: string;
  type: string;
  size: number;
}

const DAILY_UPLOADS = 300;

const refresh = (id?: number) => {
  revalidatePath("/ems/documents");
  revalidatePath("/ems/info");
  if (id) revalidatePath(`/ems/documents/${id}`);
};

/** Ссылка на загрузку файла документа в бакет: тип и размер проверяются здесь и входят в подпись. */
export async function requestDocUpload(file: { type: string; size: number }): Promise<DocUploadTicket> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await canPublishDocs(viewer)))
    return { ok: false, message: "Загружать документы могут PSID, инструкторы, HighStaff и руководство." };
  const ext = DOC_FILES.types[file.type];
  if (!ext) return { ok: false, message: `Формат не подходит: ${DOC_FILES.label}.` };
  if (!Number.isInteger(file.size) || file.size <= 0 || file.size > DOC_FILES.maxBytes)
    return { ok: false, message: `Файл слишком большой: ${DOC_FILES.label}.` };
  const storage = getStorage();
  if (!storage) return { ok: false, message: "Хранилище файлов не настроено (S3_* в apps/web/.env)." };
  if ((await countRecentEmsMedia(getDb(), viewer.discordId)).files >= DAILY_UPLOADS)
    return { ok: false, message: "Слишком много файлов за сутки. Попробуйте завтра." };
  const key = `docs/${randomBytes(12).toString("hex")}.${ext}`;
  await registerEmsMedia(getDb(), {
    key,
    ownerId: viewer.discordId,
    kind: "doc",
    mime: file.type,
    size: file.size,
  });
  return { ok: true, key, url: await storage.uploadUrl(key, file.type, file.size), contentType: file.type };
}

function fileOf(f: UploadedDocFile) {
  const ext = DOC_FILES.types[f.type];
  if (!ext || !Number.isInteger(f.size) || f.size <= 0 || f.size > DOC_FILES.maxBytes) return null;
  return { key: f.key, fileName: cleanFileName(f.name, ext), mime: f.type, size: f.size };
}

/** Новый документ из загруженного файла — черновик. Опубликовать — отдельной кнопкой. */
export async function createDoc(
  meta: { title: unknown; description: unknown; category: unknown },
  uploaded: UploadedDocFile,
): Promise<DocResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await canPublishDocs(viewer)))
    return { ok: false, message: "Загружать документы могут PSID, инструкторы, HighStaff и руководство." };
  const m = checkDocMeta(meta);
  if (typeof m === "string") return { ok: false, message: m };
  const file = fileOf(uploaded);
  if (!file) return { ok: false, message: "Файл не подходит: загрузите его заново." };
  const id = await createEmsDoc(getDb(), m, file, viewer.discordId);
  if (!id) return { ok: false, message: "Файл не найден: загрузите его заново." };
  refresh();
  return { ok: true, id, message: "Черновик сохранён." };
}

async function editable(id: number) {
  const viewer = await getViewer();
  const doc = Number.isSafeInteger(id) ? await getEmsDoc(getDb(), id) : null;
  if (!doc || !viewer.discordId) return { viewer, doc: null };
  return { viewer, doc: canEditDoc(viewer, doc) ? doc : null };
}

const NOT_YOURS: DocResult = { ok: false, message: "Править документ может только его автор." };

export async function saveDocMeta(
  id: number,
  meta: { title: unknown; description: unknown; category: unknown },
): Promise<DocResult> {
  const { viewer, doc } = await editable(id);
  if (!doc) return NOT_YOURS;
  const m = checkDocMeta(meta);
  if (typeof m === "string") return { ok: false, message: m };
  await updateEmsDocMeta(getDb(), id, m, viewer.discordId!);
  refresh(id);
  return { ok: true, message: "Сохранено." };
}

/** Новая редакция файла: прежняя остаётся в истории версий. */
export async function addDocVersion(
  id: number,
  uploaded: UploadedDocFile,
  note: unknown,
): Promise<DocResult> {
  const { viewer, doc } = await editable(id);
  if (!doc) return NOT_YOURS;
  const text = typeof note === "string" ? note.trim().slice(0, DOC_LIMITS.note) : "";
  const file = fileOf(uploaded);
  if (!file) return { ok: false, message: "Файл не подходит: загрузите его заново." };
  const version = await addEmsDocVersion(getDb(), id, file, text, viewer.discordId!);
  if (!version) return { ok: false, message: "Файл не найден: загрузите его заново." };
  refresh(id);
  return { ok: true, message: `Загружена версия ${version}.` };
}

/** Опубликовать сразу в реестр, без согласования (Б3). */
export async function publishDoc(id: number): Promise<DocResult> {
  const { viewer, doc } = await editable(id);
  if (!doc) return NOT_YOURS;
  if (!(await canPublishDocs(viewer)))
    return { ok: false, message: "Публикуют PSID, инструкторы, HighStaff и руководство." };
  if (!(await publishEmsDoc(getDb(), id, viewer.discordId!)))
    return { ok: false, message: "Документ уже опубликован." };
  refresh(id);
  return { ok: true, message: "Опубликовано." };
}

export async function deleteDoc(id: number): Promise<DocResult> {
  const viewer = await getViewer();
  const doc = Number.isSafeInteger(id) ? await getEmsDoc(getDb(), id) : null;
  if (!doc || !viewer.discordId || !(await canDeleteDoc(viewer, doc)))
    return {
      ok: false,
      message: "Черновик удаляет автор, опубликованный документ — только CD/DCD.",
    };
  const r = await deleteEmsDoc(getDb(), id, viewer.discordId);
  if (!r) return { ok: false, message: "Документ не найден." };
  const storage = getStorage();
  for (const key of r.fileKeys) await storage?.delete(key).catch(() => {});
  refresh(id);
  return { ok: true, message: "Удалено." };
}
