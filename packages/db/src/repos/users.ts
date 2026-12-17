/** Личные дела, заметки и история дела (database/users.py, database/cases.py старого бота). */
import { Setting } from "@shelby/core";
import { and, asc, count, desc, eq, isNotNull, ne } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso, upsertSet } from "../helpers";
import { caseHistory, caseNotes, users, warnings } from "../schema";
import { getSetting } from "./settings";

export type UserRow = typeof users.$inferSelect;
export type CaseNoteRow = typeof caseNotes.$inferSelect;
export type CaseHistoryRow = typeof caseHistory.$inferSelect;

/** Баллы нового дела, если в «Наказания и баллы» не задано другое. */
export const DEFAULT_POINTS = 100;

export async function getUser(db: Db, discordId: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.discordId, discordId)).limit(1);
  return row ?? null;
}

/** Баллы нового личного дела: настройка «Баллы при вступлении» или DEFAULT_POINTS. */
export async function startPoints(db: Db): Promise<number> {
  const value = await getSetting(db, Setting.PUNISHMENTS, {});
  const points =
    value && typeof value === "object" ? (value as Record<string, unknown>).start_points : undefined;
  return typeof points === "number" && Number.isInteger(points) && points >= 0 ? points : DEFAULT_POINTS;
}

export interface ProfileFields {
  username?: string | null;
  globalName?: string | null;
  faction?: string | null;
  realName?: string | null;
  age?: number | null;
  birthday?: string | null;
  static?: string | null;
  inGameNick?: string | null;
  source?: string | null;
  status?: string | null;
  points?: number | null;
  acceptedBy?: string | null;
  verifiedBy?: string | null;
  joinedAt?: string | null;
  leftAt?: string | null;
}

/** Создаёт дело или обновляет его. Поля со значением null/undefined при обновлении не меняются. */
export async function saveUserProfile(db: Db, discordId: string, fields: ProfileFields): Promise<void> {
  const ts = nowIso();
  const keys = [
    "username",
    "globalName",
    "faction",
    "realName",
    "age",
    "birthday",
    "static",
    "inGameNick",
    "source",
    "status",
    "points",
    "acceptedBy",
    "verifiedBy",
    "joinedAt",
    "leftAt",
  ] as const;
  const row: Record<string, unknown> = { discordId };
  for (const key of keys) row[key] = fields[key] ?? null;
  row.status = fields.status ?? "none";
  row.points = fields.points ?? (await startPoints(db));
  row.createdAt = ts;
  row.updatedAt = ts;
  const changed = keys.filter((key) => fields[key] !== null && fields[key] !== undefined);
  await db
    .insert(users)
    .values(row as typeof users.$inferInsert)
    .onDuplicateKeyUpdate(upsertSet(users, [...changed, "updatedAt"]));
}

/** Все личные дела (кроме «нет дела») с полями для списка и поиска в панели дел. */
export async function listCaseFiles(db: Db) {
  return db
    .select({
      discordId: users.discordId,
      username: users.username,
      globalName: users.globalName,
      realName: users.realName,
      static: users.static,
      inGameNick: users.inGameNick,
      status: users.status,
    })
    .from(users)
    .where(ne(users.status, "none"));
}

export type CaseFileRow = Awaited<ReturnType<typeof listCaseFiles>>[number];

/** Рейтинг баллов: активные личные дела, больше баллов — выше (при равенстве — раньше вступил). */
export async function listRating(db: Db) {
  return db
    .select({
      discordId: users.discordId,
      inGameNick: users.inGameNick,
      static: users.static,
      points: users.points,
    })
    .from(users)
    .where(eq(users.status, "active"))
    .orderBy(desc(users.points), asc(users.joinedAt), asc(users.discordId));
}

export type RatingRow = Awaited<ReturnType<typeof listRating>>[number];

export async function activeWarningCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(warnings)
    .where(and(eq(warnings.userId, userId), eq(warnings.active, 1)));
  return Number(row?.n ?? 0);
}

export async function addCaseNote(db: Db, userId: string, authorId: string, note: string): Promise<void> {
  await db.insert(caseNotes).values({ userId, authorId, note, createdAt: nowIso() });
}

export async function getCaseNotes(db: Db, userId: string, limit = 5): Promise<CaseNoteRow[]> {
  return db
    .select()
    .from(caseNotes)
    .where(eq(caseNotes.userId, userId))
    .orderBy(desc(caseNotes.id))
    .limit(limit);
}

export async function addCaseHistory(
  db: Db,
  row: {
    userId: string;
    action: string;
    oldValue?: string | null;
    newValue?: string | null;
    authorId?: string | null;
    reason?: string | null;
  },
): Promise<void> {
  await db.insert(caseHistory).values({
    userId: row.userId,
    action: row.action,
    oldValue: row.oldValue ?? null,
    newValue: row.newValue ?? null,
    authorId: row.authorId ?? null,
    reason: row.reason ?? null,
    createdAt: nowIso(),
  });
}

export async function getCaseHistory(db: Db, userId: string, limit = 10): Promise<CaseHistoryRow[]> {
  return db
    .select()
    .from(caseHistory)
    .where(eq(caseHistory.userId, userId))
    .orderBy(desc(caseHistory.id))
    .limit(limit);
}

/** Активные участники с указанной датой рождения (день сравнивается в коде: 29 февраля). */
export async function listBirthdays(db: Db): Promise<{ discordId: string; birthday: string | null }[]> {
  return db
    .select({ discordId: users.discordId, birthday: users.birthday })
    .from(users)
    .where(and(eq(users.status, "active"), isNotNull(users.birthday)));
}

/** Активный участник ушёл (или кикнут/забанен). true, если статус изменился. */
export async function markUserLeft(db: Db, discordId: string, status = "left"): Promise<boolean> {
  const ts = nowIso();
  const [result] = await db
    .update(users)
    .set({ status, leftAt: ts, updatedAt: ts })
    .where(and(eq(users.discordId, discordId), eq(users.status, "active")));
  return result.affectedRows > 0;
}
