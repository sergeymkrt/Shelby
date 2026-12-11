/**
 * Документы EMS (Б3): черновики автора, реестр опубликованных, ветка версий файла. Правки — в журнал
 * действий. Файл в версию попадает, только если его загрузил этот же человек (ems_media, kind = doc).
 */
import type { DocMeta } from "@shelby/core/site";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "../client";
import { emsDocs, emsDocVersions, emsMedia } from "../schema";
import { writeEmsAudit } from "./ems";

export type EmsDocRow = typeof emsDocs.$inferSelect;
export type EmsDocVersionRow = typeof emsDocVersions.$inferSelect;

export interface DocFile {
  key: string;
  fileName: string;
  mime: string;
  size: number;
}

export interface EmsDocWithFile extends EmsDocRow {
  file: EmsDocVersionRow | null;
}

async function withFiles(db: Db, docs: EmsDocRow[]): Promise<EmsDocWithFile[]> {
  const current = docs.filter((d) => d.version);
  const files = current.length
    ? await db
        .select()
        .from(emsDocVersions)
        .where(
          or(
            ...current.map((d) => and(eq(emsDocVersions.docId, d.id), eq(emsDocVersions.version, d.version))),
          ),
        )
    : [];
  const byDoc = new Map(files.map((f) => [f.docId, f]));
  return docs.map((d) => ({ ...d, file: (d.version && byDoc.get(d.id)) || null }));
}

/** Реестр: опубликованные и не удалённые, новые сверху. */
export async function listPublishedEmsDocs(db: Db, limit = 500): Promise<EmsDocWithFile[]> {
  const docs = await db
    .select()
    .from(emsDocs)
    .where(and(eq(emsDocs.status, "published"), isNull(emsDocs.deletedAt)))
    .orderBy(desc(emsDocs.publishedAt))
    .limit(limit);
  return withFiles(db, docs);
}

export async function listMyEmsDocDrafts(db: Db, authorId: string): Promise<EmsDocWithFile[]> {
  const docs = await db
    .select()
    .from(emsDocs)
    .where(and(eq(emsDocs.authorId, authorId), eq(emsDocs.status, "draft"), isNull(emsDocs.deletedAt)))
    .orderBy(desc(emsDocs.updatedAt));
  return withFiles(db, docs);
}

export async function getEmsDoc(db: Db, id: number): Promise<EmsDocWithFile | null> {
  const [doc] = await db.select().from(emsDocs).where(eq(emsDocs.id, id)).limit(1);
  if (!doc) return null;
  return (await withFiles(db, [doc]))[0]!;
}

/** Документ, в одной из версий которого лежит этот файл; null — файл не в документе (/media проверяет доступ). */
export async function findEmsDocByFileKey(db: Db, key: string): Promise<EmsDocRow | null> {
  const [row] = await db
    .select({ doc: emsDocs })
    .from(emsDocVersions)
    .innerJoin(emsDocs, eq(emsDocs.id, emsDocVersions.docId))
    .where(eq(emsDocVersions.fileKey, key))
    .limit(1);
  return row?.doc ?? null;
}

export async function listEmsDocVersions(db: Db, docId: number): Promise<EmsDocVersionRow[]> {
  return db
    .select()
    .from(emsDocVersions)
    .where(eq(emsDocVersions.docId, docId))
    .orderBy(desc(emsDocVersions.version));
}

/** Файл можно взять в документ: загрузил этот человек, это файл документа, и он ещё нигде не использован. */
async function fileUsable(db: Db, key: string, ownerId: string): Promise<boolean> {
  const [media] = await db.select().from(emsMedia).where(eq(emsMedia.key, key)).limit(1);
  if (!media || media.ownerId !== ownerId || media.kind !== "doc") return false;
  const [used] = await db
    .select({ docId: emsDocVersions.docId })
    .from(emsDocVersions)
    .where(eq(emsDocVersions.fileKey, key))
    .limit(1);
  return !used;
}

/** Новый документ — черновик с первой версией файла. null — файл чужой или уже использован. */
export async function createEmsDoc(
  db: Db,
  meta: DocMeta,
  file: DocFile,
  by: string,
  now = new Date(),
): Promise<number | null> {
  if (!(await fileUsable(db, file.key, by))) return null;
  return db.transaction(async (tx) => {
    const [res] = await tx.insert(emsDocs).values({
      ...meta,
      authorId: by,
      status: "draft",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const id = res.insertId;
    await tx.insert(emsDocVersions).values({
      docId: id,
      version: 1,
      fileKey: file.key,
      fileName: file.fileName,
      mime: file.mime,
      size: file.size,
      note: "",
      createdAt: now,
      createdBy: by,
    });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "doc.create",
        objectType: "doc",
        objectId: String(id),
        newValue: meta,
        summary: `Черновик документа «${meta.title}»`,
      },
      now,
    );
    return id;
  });
}

export async function updateEmsDocMeta(
  db: Db,
  id: number,
  meta: DocMeta,
  by: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [doc] = await tx.select().from(emsDocs).where(eq(emsDocs.id, id)).for("update");
    if (!doc || doc.deletedAt) return false;
    await tx
      .update(emsDocs)
      .set({ ...meta, updatedAt: now })
      .where(eq(emsDocs.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "doc.edit",
        objectType: "doc",
        objectId: String(id),
        oldValue: { title: doc.title, description: doc.description, category: doc.category },
        newValue: meta,
        summary: `Документ «${meta.title}»: изменено описание`,
      },
      now,
    );
    return true;
  });
}

/** Новая редакция файла: прежние версии остаются. null — нет документа или файл не подходит. */
export async function addEmsDocVersion(
  db: Db,
  id: number,
  file: DocFile,
  note: string,
  by: string,
  now = new Date(),
): Promise<number | null> {
  if (!(await fileUsable(db, file.key, by))) return null;
  return db.transaction(async (tx) => {
    const [doc] = await tx.select().from(emsDocs).where(eq(emsDocs.id, id)).for("update");
    if (!doc || doc.deletedAt) return null;
    const version = doc.version + 1;
    await tx.insert(emsDocVersions).values({
      docId: id,
      version,
      fileKey: file.key,
      fileName: file.fileName,
      mime: file.mime,
      size: file.size,
      note,
      createdAt: now,
      createdBy: by,
    });
    await tx.update(emsDocs).set({ version, updatedAt: now }).where(eq(emsDocs.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "doc.version",
        objectType: "doc",
        objectId: String(id),
        newValue: { version, fileName: file.fileName, note },
        summary: `Документ «${doc.title}»: версия ${version}${note ? ` — ${note}` : ""}`,
      },
      now,
    );
    return version;
  });
}

export async function publishEmsDoc(db: Db, id: number, by: string, now = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [doc] = await tx.select().from(emsDocs).where(eq(emsDocs.id, id)).for("update");
    if (!doc || doc.deletedAt || doc.status === "published" || !doc.version) return false;
    await tx
      .update(emsDocs)
      .set({ status: "published", publishedAt: now, updatedAt: now })
      .where(eq(emsDocs.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "doc.publish",
        objectType: "doc",
        objectId: String(id),
        summary: `Опубликован документ «${doc.title}»`,
      },
      now,
    );
    return true;
  });
}

/**
 * Удалить. Черновик удаляется целиком (вернутся ключи файлов — убрать из бакета). Опубликованный —
 * помечается удалённым: файлы и версии остаются для журнала.
 */
export async function deleteEmsDoc(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<{ fileKeys: string[] } | null> {
  return db.transaction(async (tx) => {
    const [doc] = await tx.select().from(emsDocs).where(eq(emsDocs.id, id)).for("update");
    if (!doc || doc.deletedAt) return null;
    let fileKeys: string[] = [];
    if (doc.status === "draft") {
      const versions = await tx.select().from(emsDocVersions).where(eq(emsDocVersions.docId, id));
      fileKeys = versions.map((v) => v.fileKey);
      await tx.delete(emsDocVersions).where(eq(emsDocVersions.docId, id));
      for (const key of fileKeys) await tx.delete(emsMedia).where(eq(emsMedia.key, key));
      await tx.delete(emsDocs).where(eq(emsDocs.id, id));
    } else {
      await tx.update(emsDocs).set({ deletedAt: now, updatedAt: now }).where(eq(emsDocs.id, id));
    }
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "doc.delete",
        objectType: "doc",
        objectId: String(id),
        oldValue: { title: doc.title, status: doc.status },
        summary: `Удалён ${doc.status === "draft" ? "черновик" : "документ"} «${doc.title}»`,
      },
      now,
    );
    return { fileKeys };
  });
}
