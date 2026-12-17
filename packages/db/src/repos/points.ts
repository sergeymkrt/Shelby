/** Баллы: изменение баланса с историей (change_points, get_points_history из database/users.py). */
import { desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { pointsHistory, users } from "../schema";
import { DEFAULT_POINTS } from "./users";

export type PointsHistoryRow = typeof pointsHistory.$inferSelect;

/** Баланс уже не тот, что видел человек (повтор запроса с сайта): изменение не применено. */
export class PointsConflict extends Error {}

/**
 * Меняет баланс на delta или устанавливает balance и пишет историю — в одной транзакции, строка дела
 * заблокирована до конца (SELECT … FOR UPDATE), поэтому одновременные изменения не теряются.
 * Возвращает [старый, новый].
 */
export async function changePoints(
  db: Db,
  userId: string,
  authorId: string,
  change: { delta?: number | null; balance?: number | null; reason?: string | null; expected?: number },
): Promise<[number, number]> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ points: users.points })
      .from(users)
      .where(eq(users.discordId, userId))
      .for("update");
    if (row && row.points === null)
      throw new TypeError(
        "int() argument must be a string, a bytes-like object or a real number, not 'NoneType'",
      );
    const old = row ? Number(row.points) : DEFAULT_POINTS;
    if (change.expected !== undefined && change.expected !== old) throw new PointsConflict(String(old));
    const next = change.balance ?? old + (change.delta || 0);
    const ts = nowIso();
    await tx.update(users).set({ points: next, updatedAt: ts }).where(eq(users.discordId, userId));
    await tx.insert(pointsHistory).values({
      userId,
      authorId,
      amount: next - old,
      balanceAfter: next,
      reason: change.reason ?? null,
      createdAt: ts,
    });
    return [old, next] as [number, number];
  });
}

export async function getPointsHistory(db: Db, userId: string, limit = 10): Promise<PointsHistoryRow[]> {
  return db
    .select()
    .from(pointsHistory)
    .where(eq(pointsHistory.userId, userId))
    .orderBy(desc(pointsHistory.id))
    .limit(limit);
}
