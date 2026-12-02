/** Выговоры (database/moderation.py старого бота) и статус дела при кике/бане (database/users.py). */
import { and, desc, eq, inArray, isNotNull, isNull, lte, not, or } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { users, warnings } from "../schema";

export type WarningRow = typeof warnings.$inferSelect;

/** Статусы дела, при которых выговоры не показываются в списке активных: человек больше не в семье. */
export const DEPARTED_STATUSES = ["left", "banned"];

/** expiresAt — ISO МСК до секунд или null для бессрочного выговора. Возвращает id. */
export async function addWarning(
  db: Db,
  row: {
    userId: string;
    authorId: string;
    reason: string;
    expiresAt?: string | null;
    evidence?: string | null;
  },
): Promise<number> {
  const [result] = await db
    .insert(warnings)
    .values({
      userId: row.userId,
      authorId: row.authorId,
      reason: row.reason,
      active: 1,
      createdAt: nowIso(),
      expiresAt: row.expiresAt ?? null,
      evidence: row.evidence ?? null,
    })
    .$returningId();
  return result!.id;
}

export async function getWarning(db: Db, warningId: number): Promise<WarningRow | null> {
  const [row] = await db.select().from(warnings).where(eq(warnings.id, warningId)).limit(1);
  return row ?? null;
}

export async function listWarnings(db: Db, userId: string, activeOnly = true): Promise<WarningRow[]> {
  const where = activeOnly
    ? and(eq(warnings.userId, userId), eq(warnings.active, 1))
    : eq(warnings.userId, userId);
  return db.select().from(warnings).where(where).orderBy(desc(warnings.id));
}

/**
 * Активные выговоры тех, кто сейчас в семье, новые сверху: для панели выговоров и списка в канале.
 * Выговоры ушедших не снимаются, а только скрываются.
 */
export async function listActiveWarnings(db: Db): Promise<WarningRow[]> {
  const rows = await db
    .select({ warning: warnings })
    .from(warnings)
    .leftJoin(users, eq(users.discordId, warnings.userId))
    .where(
      and(eq(warnings.active, 1), or(isNull(users.status), not(inArray(users.status, DEPARTED_STATUSES)))),
    )
    .orderBy(desc(warnings.id));
  return rows.map((r) => r.warning);
}

/** Снимает активный выговор. false, если он уже снят (например, истёк одновременно). */
export async function deactivateWarning(
  db: Db,
  warningId: number,
  removedBy: string | null,
  removeReason: string | null = null,
): Promise<boolean> {
  const [result] = await db
    .update(warnings)
    .set({ active: 0, removedAt: nowIso(), removedBy, removeReason })
    .where(and(eq(warnings.id, warningId), eq(warnings.active, 1)));
  return result.affectedRows > 0;
}

/** Снимает выговоры, у которых expires_at <= now (ISO МСК до секунд). Возвращает снятые строки. */
export async function expireWarnings(db: Db, now: string): Promise<WarningRow[]> {
  const due = await db
    .select()
    .from(warnings)
    .where(and(eq(warnings.active, 1), isNotNull(warnings.expiresAt), lte(warnings.expiresAt, now)));
  const expired: WarningRow[] = [];
  for (const row of due) {
    if (await deactivateWarning(db, row.id, null, "Истёк срок")) expired.push(row);
  }
  return expired;
}

/** Ставит статус ушедшего (left/banned) существующему делу, если оно есть. */
export async function setUserStatus(db: Db, discordId: string, status: string): Promise<void> {
  const ts = nowIso();
  await db.update(users).set({ status, leftAt: ts, updatedAt: ts }).where(eq(users.discordId, discordId));
}
