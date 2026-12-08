/**
 * Публичный EMS (этап 6): устав с прошлыми редакциями статей (Б2), личные шпаргалки и прейскурант (Б4).
 * Правки устава и цен пишутся в журнал действий (ems_audit_log), шпаргалки — личное, без журнала.
 */
import {
  CHARTER_LIMITS,
  type CharterArticleInput,
  type CharterChapterInput,
  type CharterDiff,
  compareArticleNumbers,
  diffCharter,
  PRICE_LIMITS,
  type ParsedCharter,
  type PriceItemInput,
} from "@shelby/core/site";
import { and, asc, count, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  emsCharterArticles,
  emsCharterArticleVersions,
  emsCharterChapters,
  emsCheatsheetItems,
  emsCheatsheets,
  emsPriceCategories,
  emsPrices,
} from "../schema";
import { writeEmsAudit } from "./ems";

// ---------------- Устав ----------------

export type CharterChapterRow = typeof emsCharterChapters.$inferSelect;
export type CharterArticleRow = typeof emsCharterArticles.$inferSelect;

/** Весь устав: главы по номеру, живые статьи по номеру. */
export async function listCharter(
  db: Db,
): Promise<{ chapters: CharterChapterRow[]; articles: CharterArticleRow[] }> {
  const [chapters, articles] = await Promise.all([
    db.select().from(emsCharterChapters).orderBy(asc(emsCharterChapters.number)),
    db.select().from(emsCharterArticles).where(isNull(emsCharterArticles.deletedAt)),
  ]);
  return { chapters, articles: articles.sort((a, b) => compareArticleNumbers(a.number, b.number)) };
}

/** Новая глава. null — глава с таким номером уже есть. */
export async function createCharterChapter(
  db: Db,
  input: CharterChapterInput,
  by: string,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsCharterChapters)
      .ignore()
      .values({ ...input, updatedAt: now, updatedBy: by });
    if (!res.affectedRows) return null;
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.chapter",
        objectType: "charter",
        objectId: String(res.insertId),
        newValue: input,
        summary: `Устав: добавлена глава ${input.number} «${input.title}»`,
      },
      now,
    );
    return res.insertId;
  });
}

/** Переименовать главу. Номер главы не меняется: он — начало номеров её статей. */
export async function renameCharterChapter(
  db: Db,
  id: number,
  title: string,
  by: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [ch] = await tx
      .select()
      .from(emsCharterChapters)
      .where(eq(emsCharterChapters.id, id))
      .for("update");
    if (!ch) return false;
    if (ch.title === title) return true;
    await tx
      .update(emsCharterChapters)
      .set({ title, updatedAt: now, updatedBy: by })
      .where(eq(emsCharterChapters.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.chapter",
        objectType: "charter",
        objectId: String(id),
        oldValue: { title: ch.title },
        newValue: { title },
        summary: `Устав: глава ${ch.number} переименована в «${title}»`,
      },
      now,
    );
    return true;
  });
}

/** Удалить главу: её статьи убираются (остаются для шпаргалок как удалённые). */
export async function deleteCharterChapter(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [ch] = await tx
      .select()
      .from(emsCharterChapters)
      .where(eq(emsCharterChapters.id, id))
      .for("update");
    if (!ch) return false;
    await tx
      .update(emsCharterArticles)
      .set({ deletedAt: now, updatedAt: now, updatedBy: by })
      .where(and(eq(emsCharterArticles.chapterId, id), isNull(emsCharterArticles.deletedAt)));
    await tx.delete(emsCharterChapters).where(eq(emsCharterChapters.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.chapter.delete",
        objectType: "charter",
        objectId: String(id),
        oldValue: { number: ch.number, title: ch.title },
        summary: `Устав: удалена глава ${ch.number} «${ch.title}»`,
      },
      now,
    );
    return true;
  });
}

async function numberTaken(tx: Db, number: string, exceptId?: number): Promise<boolean> {
  const [row] = await tx
    .select({ id: emsCharterArticles.id })
    .from(emsCharterArticles)
    .where(
      and(
        eq(emsCharterArticles.number, number),
        isNull(emsCharterArticles.deletedAt),
        exceptId ? ne(emsCharterArticles.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return !!row;
}

export type ArticleSaveResult =
  { ok: true; id: number; version: number } | { ok: false; reason: "missing" | "duplicate" | "conflict" };

/** Новая статья в главе. Номер среди живых статей уникален. */
export async function createCharterArticle(
  db: Db,
  chapterId: number,
  input: CharterArticleInput,
  by: string,
  now = new Date(),
): Promise<ArticleSaveResult> {
  return db.transaction(async (tx) => {
    const [ch] = await tx
      .select()
      .from(emsCharterChapters)
      .where(eq(emsCharterChapters.id, chapterId))
      .for("update");
    if (!ch) return { ok: false, reason: "missing" };
    if (await numberTaken(tx as unknown as Db, input.number)) return { ok: false, reason: "duplicate" };
    const [res] = await tx
      .insert(emsCharterArticles)
      .values({ ...input, chapterId, updatedAt: now, updatedBy: by });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.article",
        objectType: "charter",
        objectId: input.number,
        newValue: input,
        summary: `Устав: добавлена статья ${input.number}`,
      },
      now,
    );
    return { ok: true, id: res.insertId, version: 1 };
  });
}

/**
 * Изменить статью. version — редакция, которую видел редактор: если статью за это время изменили,
 * ничего не перезапишется. Прошлая редакция сохраняется; без изменений версия не растёт.
 */
export async function updateCharterArticle(
  db: Db,
  id: number,
  input: CharterArticleInput,
  version: number,
  by: string,
  now = new Date(),
): Promise<ArticleSaveResult> {
  return db.transaction(async (tx) => {
    const [a] = await tx
      .select()
      .from(emsCharterArticles)
      .where(and(eq(emsCharterArticles.id, id), isNull(emsCharterArticles.deletedAt)))
      .for("update");
    if (!a) return { ok: false, reason: "missing" };
    if (a.version !== version) return { ok: false, reason: "conflict" };
    if (a.number === input.number && a.title === input.title && a.body === input.body)
      return { ok: true, id, version };
    if (input.number !== a.number && (await numberTaken(tx as unknown as Db, input.number, id)))
      return { ok: false, reason: "duplicate" };
    await tx.insert(emsCharterArticleVersions).values({
      articleId: id,
      version: a.version,
      number: a.number,
      title: a.title,
      body: a.body,
      savedAt: a.updatedAt,
      savedBy: a.updatedBy,
    });
    await tx
      .update(emsCharterArticles)
      .set({ ...input, version: a.version + 1, updatedAt: now, updatedBy: by })
      .where(eq(emsCharterArticles.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.article",
        objectType: "charter",
        objectId: input.number,
        oldValue: { number: a.number, title: a.title, version: a.version },
        newValue: { number: input.number, title: input.title, version: a.version + 1 },
        summary:
          a.number === input.number
            ? `Устав: изменена статья ${input.number}`
            : `Устав: статья ${a.number} изменена и стала ${input.number}`,
      },
      now,
    );
    return { ok: true, id, version: a.version + 1 };
  });
}

/** Убрать статью из устава. Шпаргалки покажут её как удалённую. */
export async function deleteCharterArticle(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [a] = await tx
      .select()
      .from(emsCharterArticles)
      .where(and(eq(emsCharterArticles.id, id), isNull(emsCharterArticles.deletedAt)))
      .for("update");
    if (!a) return false;
    await tx
      .update(emsCharterArticles)
      .set({ deletedAt: now, updatedAt: now, updatedBy: by })
      .where(eq(emsCharterArticles.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.article.delete",
        objectType: "charter",
        objectId: a.number,
        oldValue: { number: a.number, title: a.title },
        summary: `Устав: удалена статья ${a.number}`,
      },
      now,
    );
    return true;
  });
}

/** Редакция статьи, какой она была в версии version (прошлая) или сейчас (текущая). */
export async function getCharterArticleVersion(
  db: Db,
  articleId: number,
  version: number,
): Promise<{ number: string; title: string; body: string } | null> {
  const [old] = await db
    .select()
    .from(emsCharterArticleVersions)
    .where(
      and(eq(emsCharterArticleVersions.articleId, articleId), eq(emsCharterArticleVersions.version, version)),
    )
    .limit(1);
  if (old) return old;
  const [cur] = await db
    .select()
    .from(emsCharterArticles)
    .where(and(eq(emsCharterArticles.id, articleId), eq(emsCharterArticles.version, version)))
    .limit(1);
  return cur ?? null;
}

/**
 * Загрузить устав целиком из разобранного текста. Статьи сверяются по номеру: изменённые получают новую
 * редакцию (id и заголовок остаются — на них ссылаются шпаргалки), которых нет в тексте — убираются.
 */
export async function importCharter(
  db: Db,
  parsed: ParsedCharter,
  by: string,
  now = new Date(),
): Promise<CharterDiff> {
  return db.transaction(async (tx) => {
    const chapters = await tx.select().from(emsCharterChapters).for("update");
    const articles = await tx
      .select()
      .from(emsCharterArticles)
      .where(isNull(emsCharterArticles.deletedAt))
      .for("update");
    const diff = diffCharter(articles, parsed);
    const byNumber = new Map(articles.map((a) => [a.number, a]));
    const stamp = { updatedAt: now, updatedBy: by };

    for (const ch of parsed.chapters) {
      const old = chapters.find((c) => c.number === ch.number);
      let chapterId: number;
      if (old) {
        chapterId = old.id;
        if (old.title !== ch.title)
          await tx
            .update(emsCharterChapters)
            .set({ title: ch.title, ...stamp })
            .where(eq(emsCharterChapters.id, old.id));
      } else {
        const [res] = await tx
          .insert(emsCharterChapters)
          .values({ number: ch.number, title: ch.title, ...stamp });
        chapterId = res.insertId;
      }
      const added = ch.articles.filter((a) => !byNumber.has(a.number));
      if (added.length)
        await tx.insert(emsCharterArticles).values(added.map((a) => ({ ...a, chapterId, ...stamp })));
      for (const a of ch.articles) {
        const cur = byNumber.get(a.number);
        if (!cur || cur.body === a.body) continue;
        await tx.insert(emsCharterArticleVersions).values({
          articleId: cur.id,
          version: cur.version,
          number: cur.number,
          title: cur.title,
          body: cur.body,
          savedAt: cur.updatedAt,
          savedBy: cur.updatedBy,
        });
        await tx
          .update(emsCharterArticles)
          .set({ body: a.body, version: cur.version + 1, ...stamp })
          .where(eq(emsCharterArticles.id, cur.id));
      }
    }

    const removed = diff.removed.map((n) => byNumber.get(n)!.id);
    if (removed.length)
      await tx
        .update(emsCharterArticles)
        .set({ deletedAt: now, ...stamp })
        .where(inArray(emsCharterArticles.id, removed));
    const gone = chapters.filter((c) => !parsed.chapters.some((p) => p.number === c.number)).map((c) => c.id);
    if (gone.length) await tx.delete(emsCharterChapters).where(inArray(emsCharterChapters.id, gone));

    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "charter.import",
        objectType: "charter",
        objectId: "all",
        newValue: diff,
        summary: `Устав загружен из текста: глав ${parsed.chapters.length}, новых статей ${diff.added.length}, изменено ${diff.changed.length}, убрано ${diff.removed.length}`,
      },
      now,
    );
    return diff;
  });
}

// ---------------- Шпаргалки ----------------

export interface CheatsheetItem {
  articleId: number;
  note: string;
  sort: number;
  seenVersion: number;
  number: string;
  title: string;
  body: string;
  version: number;
  deleted: boolean;
}

export interface Cheatsheet {
  id: number;
  title: string;
  sort: number;
  items: CheatsheetItem[];
}

/** Шпаргалки человека с пунктами и текущим видом статей. */
export async function listCheatsheets(db: Db, ownerId: string): Promise<Cheatsheet[]> {
  const sheets = await db
    .select()
    .from(emsCheatsheets)
    .where(eq(emsCheatsheets.ownerId, ownerId))
    .orderBy(asc(emsCheatsheets.sort), asc(emsCheatsheets.id));
  if (!sheets.length) return [];
  const items = await db
    .select({ item: emsCheatsheetItems, article: emsCharterArticles })
    .from(emsCheatsheetItems)
    .innerJoin(emsCharterArticles, eq(emsCharterArticles.id, emsCheatsheetItems.articleId))
    .where(
      inArray(
        emsCheatsheetItems.sheetId,
        sheets.map((s) => s.id),
      ),
    )
    .orderBy(asc(emsCheatsheetItems.sort), asc(emsCheatsheetItems.addedAt));
  return sheets.map((s) => ({
    id: s.id,
    title: s.title,
    sort: s.sort,
    items: items
      .filter((r) => r.item.sheetId === s.id)
      .map((r) => ({
        articleId: r.article.id,
        note: r.item.note,
        sort: r.item.sort,
        seenVersion: r.item.seenVersion,
        number: r.article.number,
        title: r.article.title,
        body: r.article.body,
        version: r.article.version,
        deleted: r.article.deletedAt !== null,
      })),
  }));
}

async function ownsSheet(db: Db, ownerId: string, sheetId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: emsCheatsheets.id })
    .from(emsCheatsheets)
    .where(and(eq(emsCheatsheets.id, sheetId), eq(emsCheatsheets.ownerId, ownerId)))
    .limit(1);
  return !!row;
}

/** Новая шпаргалка в конце списка. null — шпаргалок уже предельно много. */
export async function createCheatsheet(
  db: Db,
  ownerId: string,
  title: string,
  now = new Date(),
): Promise<number | null> {
  const { n, last } = (
    await db
      .select({ n: count(), last: sql<number | null>`max(${emsCheatsheets.sort})` })
      .from(emsCheatsheets)
      .where(eq(emsCheatsheets.ownerId, ownerId))
  )[0]!;
  if (n >= CHARTER_LIMITS.sheets) return null;
  const [res] = await db
    .insert(emsCheatsheets)
    .values({ ownerId, title, sort: Number(last ?? -1) + 1, createdAt: now, updatedAt: now });
  return res.insertId;
}

export async function renameCheatsheet(
  db: Db,
  ownerId: string,
  sheetId: number,
  title: string,
  now = new Date(),
): Promise<boolean> {
  const [res] = await db
    .update(emsCheatsheets)
    .set({ title, updatedAt: now })
    .where(and(eq(emsCheatsheets.id, sheetId), eq(emsCheatsheets.ownerId, ownerId)));
  return res.affectedRows > 0;
}

export async function deleteCheatsheet(db: Db, ownerId: string, sheetId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await ownsSheet(tx as unknown as Db, ownerId, sheetId))) return false;
    await tx.delete(emsCheatsheetItems).where(eq(emsCheatsheetItems.sheetId, sheetId));
    await tx.delete(emsCheatsheets).where(eq(emsCheatsheets.id, sheetId));
    return true;
  });
}

/** Порядок шпаргалок: ids в нужном порядке; чужие и неизвестные пропускаются. */
export async function reorderCheatsheets(db: Db, ownerId: string, ids: readonly number[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries())
      await tx
        .update(emsCheatsheets)
        .set({ sort: i })
        .where(and(eq(emsCheatsheets.id, id), eq(emsCheatsheets.ownerId, ownerId)));
  });
}

/** Добавить статью в шпаргалку (повтор ничего не делает). Видна текущая редакция статьи. */
export async function addCheatsheetItem(
  db: Db,
  ownerId: string,
  sheetId: number,
  articleId: number,
  now = new Date(),
): Promise<"ok" | "missing" | "full"> {
  return db.transaction(async (tx) => {
    if (!(await ownsSheet(tx as unknown as Db, ownerId, sheetId))) return "missing";
    const [article] = await tx
      .select({ version: emsCharterArticles.version })
      .from(emsCharterArticles)
      .where(and(eq(emsCharterArticles.id, articleId), isNull(emsCharterArticles.deletedAt)))
      .limit(1);
    if (!article) return "missing";
    const { n, last } = (
      await tx
        .select({ n: count(), last: sql<number | null>`max(${emsCheatsheetItems.sort})` })
        .from(emsCheatsheetItems)
        .where(eq(emsCheatsheetItems.sheetId, sheetId))
    )[0]!;
    if (n >= CHARTER_LIMITS.sheetItems) return "full";
    await tx
      .insert(emsCheatsheetItems)
      .ignore()
      .values({
        sheetId,
        articleId,
        note: "",
        sort: Number(last ?? -1) + 1,
        seenVersion: article.version,
        addedAt: now,
      });
    await tx.update(emsCheatsheets).set({ updatedAt: now }).where(eq(emsCheatsheets.id, sheetId));
    return "ok";
  });
}

export async function removeCheatsheetItem(
  db: Db,
  ownerId: string,
  sheetId: number,
  articleId: number,
): Promise<boolean> {
  if (!(await ownsSheet(db, ownerId, sheetId))) return false;
  const [res] = await db
    .delete(emsCheatsheetItems)
    .where(and(eq(emsCheatsheetItems.sheetId, sheetId), eq(emsCheatsheetItems.articleId, articleId)));
  return res.affectedRows > 0;
}

/** Своя заметка к пункту шпаргалки. */
export async function saveCheatsheetNote(
  db: Db,
  ownerId: string,
  sheetId: number,
  articleId: number,
  note: string,
): Promise<boolean> {
  if (!(await ownsSheet(db, ownerId, sheetId))) return false;
  const [res] = await db
    .update(emsCheatsheetItems)
    .set({ note })
    .where(and(eq(emsCheatsheetItems.sheetId, sheetId), eq(emsCheatsheetItems.articleId, articleId)));
  return res.affectedRows > 0;
}

/** «Ознакомился»: пункт считает текущую редакцию статьи увиденной. */
export async function markCheatsheetItemSeen(
  db: Db,
  ownerId: string,
  sheetId: number,
  articleId: number,
): Promise<boolean> {
  if (!(await ownsSheet(db, ownerId, sheetId))) return false;
  const [res] = await db
    .update(emsCheatsheetItems)
    .set({
      seenVersion: sql`(select ${emsCharterArticles.version} from ${emsCharterArticles} where ${emsCharterArticles.id} = ${articleId})`,
    })
    .where(and(eq(emsCheatsheetItems.sheetId, sheetId), eq(emsCheatsheetItems.articleId, articleId)));
  return res.affectedRows > 0;
}

/** Порядок пунктов шпаргалки: articleIds в нужном порядке. */
export async function reorderCheatsheetItems(
  db: Db,
  ownerId: string,
  sheetId: number,
  articleIds: readonly number[],
): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await ownsSheet(tx as unknown as Db, ownerId, sheetId))) return false;
    for (const [i, articleId] of articleIds.entries())
      await tx
        .update(emsCheatsheetItems)
        .set({ sort: i })
        .where(and(eq(emsCheatsheetItems.sheetId, sheetId), eq(emsCheatsheetItems.articleId, articleId)));
    return true;
  });
}

// ---------------- Прейскурант ----------------

export type PriceCategoryRow = typeof emsPriceCategories.$inferSelect;
export type PriceRow = typeof emsPrices.$inferSelect;

export async function listPrices(db: Db): Promise<{ categories: PriceCategoryRow[]; items: PriceRow[] }> {
  const [categories, items] = await Promise.all([
    db.select().from(emsPriceCategories).orderBy(asc(emsPriceCategories.sort), asc(emsPriceCategories.id)),
    db.select().from(emsPrices).orderBy(asc(emsPrices.sort), asc(emsPrices.id)),
  ]);
  return { categories, items };
}

/** Главные цены для Б1 — в порядке категорий и позиций. */
export async function listFeaturedPrices(db: Db): Promise<PriceRow[]> {
  const { categories, items } = await listPrices(db);
  const order = new Map(categories.map((c, i) => [c.id, i]));
  return items
    .filter((i) => i.featured)
    .sort((a, b) => (order.get(a.categoryId) ?? 0) - (order.get(b.categoryId) ?? 0));
}

const priceAudit = (
  tx: Db,
  by: string,
  action: string,
  id: number,
  summary: string,
  now: Date,
  oldValue?: unknown,
  newValue?: unknown,
) =>
  writeEmsAudit(
    tx,
    { actorId: by, action, objectType: "prices", objectId: String(id), oldValue, newValue, summary },
    now,
  );

export async function createPriceCategory(
  db: Db,
  title: string,
  by: string,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    const { last } = (
      await tx.select({ last: sql<number | null>`max(${emsPriceCategories.sort})` }).from(emsPriceCategories)
    )[0]!;
    const [res] = await tx.insert(emsPriceCategories).values({ title, sort: Number(last ?? -1) + 1 });
    await priceAudit(
      tx as unknown as Db,
      by,
      "prices.category",
      res.insertId,
      `Прейскурант: категория «${title}»`,
      now,
    );
    return res.insertId;
  });
}

export async function renamePriceCategory(
  db: Db,
  id: number,
  title: string,
  by: string,
  now = new Date(),
): Promise<boolean> {
  const [res] = await db.update(emsPriceCategories).set({ title }).where(eq(emsPriceCategories.id, id));
  if (res.affectedRows)
    await priceAudit(db, by, "prices.category", id, `Прейскурант: категория переименована в «${title}»`, now);
  return res.affectedRows > 0;
}

/** Удалить категорию — только пустую, чтобы не потерять цены случайно. */
export async function deletePriceCategory(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<"ok" | "missing" | "not-empty"> {
  return db.transaction(async (tx) => {
    const [cat] = await tx
      .select()
      .from(emsPriceCategories)
      .where(eq(emsPriceCategories.id, id))
      .for("update");
    if (!cat) return "missing";
    const { n } = (await tx.select({ n: count() }).from(emsPrices).where(eq(emsPrices.categoryId, id)))[0]!;
    if (n) return "not-empty";
    await tx.delete(emsPriceCategories).where(eq(emsPriceCategories.id, id));
    await priceAudit(
      tx as unknown as Db,
      by,
      "prices.category.delete",
      id,
      `Прейскурант: удалена категория «${cat.title}»`,
      now,
    );
    return "ok";
  });
}

export async function reorderPriceCategories(db: Db, ids: readonly number[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries())
      await tx.update(emsPriceCategories).set({ sort: i }).where(eq(emsPriceCategories.id, id));
  });
}

export type PriceSaveResult = { ok: true; id: number } | { ok: false; reason: "missing" | "featured-full" };

async function featuredFull(tx: Db, exceptId?: number): Promise<boolean> {
  const { n } = (
    await tx
      .select({ n: count() })
      .from(emsPrices)
      .where(and(eq(emsPrices.featured, true), exceptId ? ne(emsPrices.id, exceptId) : undefined))
  )[0]!;
  return n >= PRICE_LIMITS.featured;
}

/** Позиция прейскуранта: новая (id = null) или правка. Главных цен — не больше пяти. */
export async function savePrice(
  db: Db,
  id: number | null,
  input: PriceItemInput,
  by: string,
  now = new Date(),
): Promise<PriceSaveResult> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [cat] = await tx
      .select({ id: emsPriceCategories.id })
      .from(emsPriceCategories)
      .where(eq(emsPriceCategories.id, input.categoryId))
      .limit(1);
    if (!cat) return { ok: false, reason: "missing" };
    if (input.featured && (await featuredFull(t, id ?? undefined)))
      return { ok: false, reason: "featured-full" };
    if (id === null) {
      const { last } = (
        await tx
          .select({ last: sql<number | null>`max(${emsPrices.sort})` })
          .from(emsPrices)
          .where(eq(emsPrices.categoryId, input.categoryId))
      )[0]!;
      const [res] = await tx
        .insert(emsPrices)
        .values({ ...input, sort: Number(last ?? -1) + 1, updatedAt: now, updatedBy: by });
      await priceAudit(
        t,
        by,
        "prices.item",
        res.insertId,
        `Прейскурант: добавлено «${input.title}»`,
        now,
        undefined,
        {
          price: input.price,
        },
      );
      return { ok: true, id: res.insertId };
    }
    const [old] = await tx.select().from(emsPrices).where(eq(emsPrices.id, id)).for("update");
    if (!old) return { ok: false, reason: "missing" };
    await tx
      .update(emsPrices)
      .set({ ...input, updatedAt: now, updatedBy: by })
      .where(eq(emsPrices.id, id));
    await priceAudit(
      t,
      by,
      "prices.item",
      id,
      old.price === input.price
        ? `Прейскурант: изменено «${input.title}»`
        : `Прейскурант: «${input.title}» — цена ${old.price} → ${input.price}`,
      now,
      { title: old.title, price: old.price },
      { title: input.title, price: input.price },
    );
    return { ok: true, id };
  });
}

/** Удалить позицию. Возвращает ключ её картинки (убрать из бакета) или null — позиции нет. */
export async function deletePrice(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<{ imageKey: string | null } | null> {
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(emsPrices).where(eq(emsPrices.id, id)).for("update");
    if (!old) return null;
    await tx.delete(emsPrices).where(eq(emsPrices.id, id));
    await priceAudit(
      tx as unknown as Db,
      by,
      "prices.item.delete",
      id,
      `Прейскурант: удалено «${old.title}»`,
      now,
      {
        title: old.title,
        price: old.price,
      },
    );
    return { imageKey: old.imageKey };
  });
}

/** Порядок позиций в категории. */
export async function reorderPrices(db: Db, categoryId: number, ids: readonly number[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries())
      await tx
        .update(emsPrices)
        .set({ sort: i })
        .where(and(eq(emsPrices.id, id), eq(emsPrices.categoryId, categoryId)));
  });
}
