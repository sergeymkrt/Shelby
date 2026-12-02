/** Чёрный список (database/blacklist.py): записи по статику и/или Discord ID, вынесенные остаются с active = 0. */
import { and, asc, eq, or, type SQL } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { blacklist } from "../schema";

export type BlacklistRow = typeof blacklist.$inferSelect;

export async function addBlacklist(
  db: Db,
  row: {
    static: string | null;
    discordId: string | null;
    reason: string;
    evidence: string | null;
    addedBy: string;
  },
): Promise<number> {
  const [result] = await db
    .insert(blacklist)
    .values({ ...row, active: 1, createdAt: nowIso() })
    .$returningId();
  return result!.id;
}

export async function getBlacklist(db: Db, entryId: number): Promise<BlacklistRow | null> {
  const [row] = await db.select().from(blacklist).where(eq(blacklist.id, entryId)).limit(1);
  return row ?? null;
}

export async function listBlacklist(db: Db, activeOnly = true): Promise<BlacklistRow[]> {
  const query = db.select().from(blacklist);
  return (activeOnly ? query.where(eq(blacklist.active, 1)) : query).orderBy(asc(blacklist.id));
}

/** Активные записи, совпавшие по Discord ID или по статику. */
export async function findBlacklist(
  db: Db,
  by: { discordId?: string | null; static?: string | null },
): Promise<BlacklistRow[]> {
  const conditions: SQL[] = [];
  if (by.discordId) conditions.push(eq(blacklist.discordId, by.discordId));
  const staticId = (by.static ?? "").trim();
  if (staticId) conditions.push(eq(blacklist.static, staticId));
  if (conditions.length === 0) return [];
  return db
    .select()
    .from(blacklist)
    .where(and(eq(blacklist.active, 1), or(...conditions)))
    .orderBy(asc(blacklist.id));
}

export async function updateBlacklist(
  db: Db,
  entryId: number,
  row: {
    static: string | null;
    discordId: string | null;
    reason: string;
    evidence: string | null;
    by: string;
  },
): Promise<void> {
  await db
    .update(blacklist)
    .set({
      static: row.static,
      discordId: row.discordId,
      reason: row.reason,
      evidence: row.evidence,
      updatedBy: row.by,
      updatedAt: nowIso(),
    })
    .where(eq(blacklist.id, entryId));
}

/** Выносит из ЧС. false, если запись уже не активна. */
export async function removeBlacklist(
  db: Db,
  entryId: number,
  by: string,
  reason: string | null,
): Promise<boolean> {
  const [result] = await db
    .update(blacklist)
    .set({ active: 0, removedBy: by, removedAt: nowIso(), removeReason: reason })
    .where(and(eq(blacklist.id, entryId), eq(blacklist.active, 1)));
  return result.affectedRows > 0;
}
