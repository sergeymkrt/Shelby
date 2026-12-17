/** Предупреждения автомодерации (`automod_strikes`): учёт и сброс по ступеням наказаний. */
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import type { Db } from "../client";
import { automodStrikes } from "../schema";

export type AutomodStrikeRow = typeof automodStrikes.$inferSelect;

/** Добавить предупреждение и вернуть число действующих (с ним), его id и id действующих. */
export async function addAutomodStrike(
  db: Db,
  strike: { userId: string; filter: string; reason: string; createdAt: string },
  /** Не старше этого ISO МСК; null — все. */
  since: string | null,
): Promise<{ id: number; active: number[] }> {
  return db.transaction(async (tx) => {
    const [res] = await tx.insert(automodStrikes).values({ ...strike, reason: strike.reason.slice(0, 500) });
    const id = Number(res.insertId);
    const rows = await tx
      .select({ id: automodStrikes.id })
      .from(automodStrikes)
      .where(
        and(
          eq(automodStrikes.userId, strike.userId),
          eq(automodStrikes.reset, 0),
          since ? gte(automodStrikes.createdAt, since) : undefined,
        ),
      )
      .orderBy(automodStrikes.id)
      .for("update");
    return { id, active: rows.map((r) => r.id) };
  });
}

export async function setAutomodStrikeStep(db: Db, id: number, step: number): Promise<void> {
  await db.update(automodStrikes).set({ step }).where(eq(automodStrikes.id, id));
}

/** Сбросить предупреждения по id. */
export async function resetAutomodStrikes(db: Db, ids: readonly number[]): Promise<void> {
  if (ids.length)
    await db
      .update(automodStrikes)
      .set({ reset: 1 })
      .where(inArray(automodStrikes.id, [...ids]));
}

/** Сбросить все действующие предупреждения участника (с сайта). */
export async function resetUserAutomodStrikes(db: Db, userId: string): Promise<number> {
  const [res] = await db
    .update(automodStrikes)
    .set({ reset: 1 })
    .where(and(eq(automodStrikes.userId, userId), eq(automodStrikes.reset, 0)));
  return res.affectedRows;
}

export async function listAutomodStrikes(db: Db, limit = 50): Promise<AutomodStrikeRow[]> {
  return db.select().from(automodStrikes).orderBy(desc(automodStrikes.id)).limit(limit);
}

/** Нарушения по фильтрам с даты (ISO МСК). */
export async function automodStrikeStats(db: Db, since: string | null) {
  return db
    .select({ filter: automodStrikes.filter, n: count() })
    .from(automodStrikes)
    .where(since ? gte(automodStrikes.createdAt, since) : undefined)
    .groupBy(automodStrikes.filter);
}
