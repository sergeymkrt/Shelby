/** Шаблоны документов А4 (№92). Сохранение с устаревшей версией — конфликт. Правки — в журнал действий. */
import { checkDocTemplate, type DocTemplate } from "@shelby/core/site";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Db } from "../client";
import { emsDocTemplates } from "../schema";
import { writeEmsAudit } from "./ems";

export interface EmsDocTemplate extends DocTemplate {
  id: number;
  version: number;
}

function parse(row: typeof emsDocTemplates.$inferSelect): EmsDocTemplate {
  let items: unknown = [];
  try {
    items = JSON.parse(row.items);
  } catch {
    // Испорченный лист открываем пустым.
  }
  const t = checkDocTemplate({ title: row.title, items });
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    items: typeof t === "string" ? [] : t.items,
  };
}

export async function listEmsDocTemplates(db: Db): Promise<{ id: number; title: string }[]> {
  return db
    .select({ id: emsDocTemplates.id, title: emsDocTemplates.title })
    .from(emsDocTemplates)
    .where(isNull(emsDocTemplates.deletedAt))
    .orderBy(asc(emsDocTemplates.title));
}

export async function getEmsDocTemplate(db: Db, id: number): Promise<EmsDocTemplate | null> {
  const [row] = await db
    .select()
    .from(emsDocTemplates)
    .where(and(eq(emsDocTemplates.id, id), isNull(emsDocTemplates.deletedAt)));
  return row ? parse(row) : null;
}

const audit = (
  db: Db,
  by: string,
  id: number,
  title: string,
  what: "create" | "edit" | "delete",
  now: Date,
) =>
  writeEmsAudit(
    db,
    {
      actorId: by,
      action: `doc_template.${what}`,
      objectType: "doc_template",
      objectId: String(id),
      summary: `Шаблон документа «${title}»: ${{ create: "создан", edit: "изменён", delete: "удалён" }[what]}`,
    },
    now,
  );

/** Сохранить: id = null — новый. null в ответе — шаблон уже изменил или удалил другой. */
export async function saveEmsDocTemplate(
  db: Db,
  input: { id: number | null; version: number; template: DocTemplate },
  by: string,
  now = new Date(),
): Promise<{ id: number; version: number } | null> {
  const { title } = input.template;
  const items = JSON.stringify(input.template.items);
  return db.transaction(async (tx) => {
    if (input.id === null) {
      const [res] = await tx
        .insert(emsDocTemplates)
        .values({ title, items, version: 1, createdAt: now, updatedAt: now, updatedBy: by });
      await audit(tx, by, res.insertId, title, "create", now);
      return { id: res.insertId, version: 1 };
    }
    const version = input.version + 1;
    const [res] = await tx
      .update(emsDocTemplates)
      .set({ title, items, version, updatedAt: now, updatedBy: by })
      .where(
        and(
          eq(emsDocTemplates.id, input.id),
          eq(emsDocTemplates.version, input.version),
          isNull(emsDocTemplates.deletedAt),
        ),
      );
    if (!res.affectedRows) return null;
    await audit(tx, by, input.id, title, "edit", now);
    return { id: input.id, version };
  });
}

/** Удалить: готовые документы остаются. */
export async function deleteEmsDocTemplate(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(emsDocTemplates).where(eq(emsDocTemplates.id, id)).for("update");
    if (!row || row.deletedAt) return false;
    await tx
      .update(emsDocTemplates)
      .set({ deletedAt: now, updatedAt: now, updatedBy: by })
      .where(eq(emsDocTemplates.id, id));
    await audit(tx, by, id, row.title, "delete", now);
    return true;
  });
}
