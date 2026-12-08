import "server-only";

import { docFileKind, emsCan } from "@shelby/core/site";
import { type EmsDocRow, type EmsDocWithFile, getEmsMemberNames } from "@shelby/db/site";
import type { DocCardView } from "@/components/docs/doc-registry";
import { getDb } from "./db";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/**
 * Б3: загружать и публиковать — PSID, инструкторы, HighStaff и руководство (§7.4). Править — только свои
 * (техадминистратор — служебное исключение). Удалять: свой черновик — автор, опубликованный — CD/DCD.
 */
export async function canPublishDocs(viewer: Viewer): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  return emsCan(viewer.actor, { permission: "publish", object: "docs", department: null }, await getGrants())
    .allowed;
}

/** Шаблоны документов (№92) правят HighStaff и руководство. */
export async function canEditDocTemplates(viewer: Viewer): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  return emsCan(
    viewer.actor,
    { permission: "configure", object: "docs", department: null },
    await getGrants(),
  ).allowed;
}

/** Шаблоны документов (№92) заполняет только руководство. */
export async function canFillDocTemplates(viewer: Viewer): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  return emsCan(viewer.actor, { permission: "export", object: "docs", department: null }, await getGrants())
    .allowed;
}

export function canEditDoc(viewer: Viewer, doc: EmsDocRow): boolean {
  return (
    !doc.deletedAt &&
    (viewer.access.admin || (viewer.discordId !== null && doc.authorId === viewer.discordId))
  );
}

export async function canDeleteDoc(viewer: Viewer, doc: EmsDocRow): Promise<boolean> {
  if (doc.deletedAt || !viewer.actor || !viewer.access.signedIn) return false;
  if (doc.status === "draft") return canEditDoc(viewer, doc);
  return emsCan(viewer.actor, { permission: "delete", object: "docs", department: null }, await getGrants())
    .allowed;
}

/** Черновик видит только автор (и техадминистратор); опубликованный — все. */
export function canViewDoc(viewer: Viewer, doc: EmsDocRow): boolean {
  if (doc.deletedAt) return false;
  return doc.status === "published" || canEditDoc(viewer, doc);
}

/** Ссылки на файл документа через /media: открыть и скачать под исходным именем. */
export function docFileLinks(file: { fileKey: string; fileName: string }) {
  const base = `/media/${file.fileKey}`;
  return { open: base, download: `${base}?download=${encodeURIComponent(file.fileName)}` };
}

export const docDay = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Moscow",
});

/** Карточки реестра: имя автора из кэша сотрудников, дата публикации (у черновика — изменения). */
export async function docCards(docs: EmsDocWithFile[]): Promise<DocCardView[]> {
  const names = await getEmsMemberNames(
    getDb(),
    docs.map((d) => d.authorId),
  );
  return docs.map((d) => {
    const links = d.file ? docFileLinks(d.file) : null;
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      category: d.category,
      author: names.get(d.authorId) ?? d.authorId,
      date: docDay.format(d.publishedAt ?? d.updatedAt),
      kind: d.file ? docFileKind(d.file.mime) : null,
      open: links?.open ?? null,
      download: links?.download ?? null,
    };
  });
}
