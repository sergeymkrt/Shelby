import { type KbArticleInput, type KbSection, isKbSection } from "@shelby/core/site";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../client";
import { emsKbArticles, emsKbRelated, emsKbSections } from "../schema";
import { writeEmsAudit } from "./ems";

export type EmsKbArticleRow = typeof emsKbArticles.$inferSelect;

export interface EmsKbArticle extends EmsKbArticleRow {
  sections: KbSection[];
}

export interface EmsKbArticleFull extends EmsKbArticle {
  related: { id: number; title: string }[];
}

async function withSections(db: Db, rows: EmsKbArticleRow[]): Promise<EmsKbArticle[]> {
  if (!rows.length) return [];
  const links = await db
    .select()
    .from(emsKbSections)
    .where(
      inArray(
        emsKbSections.articleId,
        rows.map((r) => r.id),
      ),
    );
  const by = new Map<number, KbSection[]>();
  for (const l of links)
    if (isKbSection(l.section)) by.set(l.articleId, [...(by.get(l.articleId) ?? []), l.section]);
  return rows.map((r) => ({ ...r, sections: by.get(r.id) ?? [] }));
}

/** Статьи раздела (или все), свежие сверху. */
export async function listEmsKbArticles(db: Db, section: KbSection | null = null): Promise<EmsKbArticle[]> {
  const rows = section
    ? await db
        .select({ a: emsKbArticles })
        .from(emsKbArticles)
        .innerJoin(emsKbSections, eq(emsKbSections.articleId, emsKbArticles.id))
        .where(and(eq(emsKbSections.section, section), isNull(emsKbArticles.deletedAt)))
        .orderBy(desc(emsKbArticles.updatedAt))
        .then((r) => r.map((x) => x.a))
    : await db
        .select()
        .from(emsKbArticles)
        .where(isNull(emsKbArticles.deletedAt))
        .orderBy(desc(emsKbArticles.updatedAt));
  return withSections(db, rows);
}

/** Заголовки всех статей — для выбора связанных. */
export async function listEmsKbTitles(db: Db): Promise<{ id: number; title: string }[]> {
  return db
    .select({ id: emsKbArticles.id, title: emsKbArticles.title })
    .from(emsKbArticles)
    .where(isNull(emsKbArticles.deletedAt))
    .orderBy(asc(emsKbArticles.title));
}

export async function getEmsKbArticle(db: Db, id: number): Promise<EmsKbArticleFull | null> {
  const [row] = await db.select().from(emsKbArticles).where(eq(emsKbArticles.id, id)).limit(1);
  if (!row || row.deletedAt) return null;
  const [article] = await withSections(db, [row]);
  const related = await db
    .select({ id: emsKbArticles.id, title: emsKbArticles.title })
    .from(emsKbRelated)
    .innerJoin(emsKbArticles, eq(emsKbArticles.id, emsKbRelated.relatedId))
    .where(and(eq(emsKbRelated.articleId, id), isNull(emsKbArticles.deletedAt)))
    .orderBy(asc(emsKbRelated.position));
  return { ...article!, related };
}

/** Категорию переименовали: поправить её в этих статьях. */
export async function renameEmsKbCategories(
  db: Db,
  renamed: readonly { articleId: number; from: string; to: string }[],
): Promise<void> {
  for (const r of renamed)
    await db
      .update(emsKbArticles)
      .set({ category: r.to })
      .where(and(eq(emsKbArticles.id, r.articleId), eq(emsKbArticles.category, r.from)));
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function writeLinks(tx: Tx, id: number, input: KbArticleInput) {
  await tx.delete(emsKbSections).where(eq(emsKbSections.articleId, id));
  await tx.insert(emsKbSections).values(input.sections.map((section) => ({ articleId: id, section })));
  await tx.delete(emsKbRelated).where(eq(emsKbRelated.articleId, id));
  const related = input.related.filter((r) => r !== id);
  if (!related.length) return;
  const alive = new Set(
    (
      await tx
        .select({ id: emsKbArticles.id })
        .from(emsKbArticles)
        .where(and(inArray(emsKbArticles.id, related), isNull(emsKbArticles.deletedAt)))
    ).map((r) => r.id),
  );
  const rows = related
    .filter((r) => alive.has(r))
    .map((relatedId, position) => ({ articleId: id, relatedId, position }));
  if (rows.length) await tx.insert(emsKbRelated).values(rows);
}

const fields = (input: KbArticleInput) => ({
  title: input.title,
  summary: input.summary,
  category: input.category,
  body: input.body,
  coverKey: input.coverKey,
});

export async function createEmsKbArticle(
  db: Db,
  input: KbArticleInput,
  by: string,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsKbArticles)
      .values({ ...fields(input), authorId: by, updatedBy: by, createdAt: now, updatedAt: now });
    const id = res.insertId;
    await writeLinks(tx, id, input);
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "kb.create",
        objectType: "kb",
        objectId: String(id),
        newValue: { title: input.title, sections: input.sections },
        summary: `Статья базы знаний «${input.title}» (${input.sections.join(", ")})`,
      },
      now,
    );
    return id;
  });
}

export type KbChange = { ok: true; version: number } | { ok: false; reason: "missing" | "conflict" };

/** Сохранить правку; expectedVersion — версия, которую открыл редактор: если статью уже поменяли — конфликт. */
export async function updateEmsKbArticle(
  db: Db,
  id: number,
  input: KbArticleInput,
  expectedVersion: number,
  by: string,
  now = new Date(),
): Promise<KbChange> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(emsKbArticles).where(eq(emsKbArticles.id, id)).for("update");
    if (!row || row.deletedAt) return { ok: false, reason: "missing" } as const;
    if (row.version !== expectedVersion) return { ok: false, reason: "conflict" } as const;
    const version = row.version + 1;
    await tx
      .update(emsKbArticles)
      .set({ ...fields(input), version, updatedBy: by, updatedAt: now })
      .where(eq(emsKbArticles.id, id));
    await writeLinks(tx, id, input);
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "kb.update",
        objectType: "kb",
        objectId: String(id),
        oldValue: { title: row.title },
        newValue: { title: input.title, sections: input.sections },
        summary: `Статья базы знаний «${input.title}» изменена`,
      },
      now,
    );
    return { ok: true, version } as const;
  });
}

export async function deleteEmsKbArticle(db: Db, id: number, by: string, now = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(emsKbArticles).where(eq(emsKbArticles.id, id)).for("update");
    if (!row || row.deletedAt) return false;
    await tx.update(emsKbArticles).set({ deletedAt: now, updatedBy: by }).where(eq(emsKbArticles.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "kb.delete",
        objectType: "kb",
        objectId: String(id),
        oldValue: { title: row.title },
        summary: `Статья базы знаний «${row.title}» удалена`,
      },
      now,
    );
    return true;
  });
}
