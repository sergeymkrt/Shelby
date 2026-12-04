import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { emsNorms } from "../schema";

export type EmsNormsRow = typeof emsNorms.$inferSelect;

/** Последняя версия нормативов отдела ("" — общие) или null, если их ещё не задавали. */
export async function getEmsNorms(db: Db, scope: string): Promise<EmsNormsRow | null> {
  const [row] = await db
    .select()
    .from(emsNorms)
    .where(eq(emsNorms.scope, scope))
    .orderBy(desc(emsNorms.version))
    .limit(1);
  return row ?? null;
}

export async function getEmsNormsVersion(
  db: Db,
  scope: string,
  version: number,
): Promise<EmsNormsRow | null> {
  const [row] = await db
    .select()
    .from(emsNorms)
    .where(and(eq(emsNorms.scope, scope), eq(emsNorms.version, version)));
  return row ?? null;
}

/** История версий без данных: свежие сверху. */
export async function listEmsNormsVersions(db: Db, scope: string) {
  return db
    .select({ version: emsNorms.version, authorId: emsNorms.authorId, createdAt: emsNorms.createdAt })
    .from(emsNorms)
    .where(eq(emsNorms.scope, scope))
    .orderBy(desc(emsNorms.version));
}

/**
 * Новая версия нормативов поверх `base` (0 — ещё не было). Кто-то сохранил раньше — null, данные не
 * пишутся: редактор просит обновить страницу. Гонку двух сохранений ловит уникальный ключ.
 */
export async function saveEmsNorms(
  db: Db,
  input: { scope: string; base: number; data: string; authorId: string },
  now = new Date(),
): Promise<number | null> {
  const current = (await getEmsNorms(db, input.scope))?.version ?? 0;
  if (current !== input.base) return null;
  try {
    await db.insert(emsNorms).values({
      scope: input.scope,
      version: current + 1,
      data: input.data,
      authorId: input.authorId,
      createdAt: now,
    });
  } catch (e) {
    const err = e as { errno?: number; cause?: { errno?: number } };
    if ((err.errno ?? err.cause?.errno) === 1062) return null;
    throw e;
  }
  return current + 1;
}
