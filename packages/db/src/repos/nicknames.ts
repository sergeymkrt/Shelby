/** Ники: история и исключения (database/nicknames.py старого бота). */
import { desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso, upsertSet } from "../helpers";
import { nickExceptions, nicknameHistory } from "../schema";

export type NickExceptionRow = typeof nickExceptions.$inferSelect;

export async function addNicknameHistory(
  db: Db,
  row: {
    userId: string;
    oldNick: string | null;
    newNick: string | null;
    autoRestored?: boolean;
    reason?: string | null;
  },
): Promise<void> {
  await db.insert(nicknameHistory).values({
    userId: row.userId,
    oldNick: row.oldNick,
    newNick: row.newNick,
    autoRestored: row.autoRestored ? 1 : 0,
    reason: row.reason ?? null,
    createdAt: nowIso(),
  });
}

/** Разрешённый ник участника. Повторный вызов заменяет запись (id сохраняется). */
export async function addNickException(
  db: Db,
  userId: string,
  allowedNick: string,
  reason: string | null = null,
  createdBy: string | null = null,
): Promise<void> {
  await db
    .insert(nickExceptions)
    .values({ userId, allowedNick, reason, createdBy, createdAt: nowIso() })
    .onDuplicateKeyUpdate(upsertSet(nickExceptions, ["allowedNick", "reason", "createdBy", "createdAt"]));
}

export async function getNickException(db: Db, userId: string): Promise<NickExceptionRow | null> {
  const [row] = await db.select().from(nickExceptions).where(eq(nickExceptions.userId, userId)).limit(1);
  return row ?? null;
}

export async function removeNickException(db: Db, userId: string): Promise<void> {
  await db.delete(nickExceptions).where(eq(nickExceptions.userId, userId));
}

export async function listNickExceptions(db: Db): Promise<NickExceptionRow[]> {
  return db.select().from(nickExceptions).orderBy(desc(nickExceptions.id));
}
