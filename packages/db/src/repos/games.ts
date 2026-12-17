/** Каталог игр, анонсы и записи участников (database/games.py старого бота). */
import { dumpsPy, parseDigits, pyLoads, pyStr } from "@shelby/core";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { gameEvents, gameParticipants, games } from "../schema";

export type GameRow = typeof games.$inferSelect;
export type GameEventRow = typeof gameEvents.$inferSelect;

/**
 * ID сообщений «начинается!» из колонки notice_ids (JSON-массив) или пустой список.
 * Как в старом боте: берутся значения, у которых str(v) — цифры. ID — строки.
 */
export function gameNoticeIds(raw: string | null | undefined): string[] {
  let value: unknown;
  try {
    value = raw ? pyLoads(raw) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const v of value) {
    if (typeof v === "boolean") continue;
    const text = pyStr(v);
    if (/^\d+$/.test(text)) ids.push(BigInt(text).toString());
    else if (parseDigits(text) !== null) ids.push(String(parseDigits(text))); // цифры другой письменности
  }
  return ids;
}

// ---------------- Каталог игр ----------------

export async function listGames(db: Db): Promise<GameRow[]> {
  return db.select().from(games).orderBy(asc(games.name));
}

export async function getGame(db: Db, gameId: number): Promise<GameRow | null> {
  const [row] = await db.select().from(games).where(eq(games.id, gameId)).limit(1);
  return row ?? null;
}

/** Игра по названию без учёта регистра (name — уже strip().lower(), как в старом боте). */
export async function getGameByName(db: Db, lowered: string): Promise<GameRow | null> {
  const [row] = await db
    .select()
    .from(games)
    .where(sql`lower(${games.name}) = ${lowered}`)
    .limit(1);
  return row ?? null;
}

export async function addGame(db: Db, name: string, imageUrl: string | null): Promise<number> {
  const [result] = await db.insert(games).values({ name, imageUrl, createdAt: nowIso() }).$returningId();
  return result!.id;
}

export async function updateGame(
  db: Db,
  gameId: number,
  values: Partial<Pick<GameRow, "name" | "imageUrl" | "roleId" | "channelId" | "enabled">>,
): Promise<void> {
  await db.update(games).set(values).where(eq(games.id, gameId));
}

export async function deleteGame(db: Db, gameId: number): Promise<void> {
  await db.delete(games).where(eq(games.id, gameId));
}

// ---------------- Анонсы ----------------

export async function addGameEvent(
  db: Db,
  event: { game: GameRow; authorId: string; channelId: string; startsAt: string; extra: string | null },
): Promise<number> {
  const [result] = await db
    .insert(gameEvents)
    .values({
      gameId: event.game.id,
      gameName: event.game.name,
      imageUrl: event.game.imageUrl,
      roleId: event.game.roleId,
      authorId: event.authorId,
      channelId: event.channelId,
      startsAt: event.startsAt,
      extra: event.extra,
      status: "SCHEDULED",
      createdAt: nowIso(),
    })
    .$returningId();
  return result!.id;
}

export async function getGameEvent(db: Db, eventId: number): Promise<GameEventRow | null> {
  const [row] = await db.select().from(gameEvents).where(eq(gameEvents.id, eventId)).limit(1);
  return row ?? null;
}

export async function setGameEventMessage(
  db: Db,
  eventId: number,
  channelId: string,
  messageId: string,
): Promise<void> {
  await db.update(gameEvents).set({ channelId, messageId }).where(eq(gameEvents.id, eventId));
}

export async function scheduledGameEvents(db: Db): Promise<GameEventRow[]> {
  return db.select().from(gameEvents).where(eq(gameEvents.status, "SCHEDULED"));
}

/** Меняет статус, только если сейчас он expected: защита от двойного тега. */
export async function setGameEventStatus(
  db: Db,
  eventId: number,
  status: string,
  expected = "SCHEDULED",
): Promise<boolean> {
  const [result] = await db
    .update(gameEvents)
    .set({ status })
    .where(and(eq(gameEvents.id, eventId), eq(gameEvents.status, expected)));
  return result.affectedRows > 0;
}

/** Перенести начало запланированной игры. false — она уже началась или отменена. */
export async function setGameEventStart(db: Db, eventId: number, startsAt: string): Promise<boolean> {
  const [result] = await db
    .update(gameEvents)
    .set({ startsAt })
    .where(and(eq(gameEvents.id, eventId), eq(gameEvents.status, "SCHEDULED")));
  return result.affectedRows > 0;
}

/** Анонсы для сайта: сначала ближайшие запланированные и идущие, затем недавние, с числом записавшихся. */
export async function listGameEventsWithCounts(
  db: Db,
  limit = 50,
): Promise<(GameEventRow & { participants: number })[]> {
  const rows = await db
    .select({ event: gameEvents, participants: sql<number>`count(${gameParticipants.userId})` })
    .from(gameEvents)
    .leftJoin(gameParticipants, eq(gameParticipants.eventId, gameEvents.id))
    .groupBy(gameEvents.id)
    .orderBy(desc(gameEvents.id))
    .limit(limit);
  return rows.map((r) => ({ ...r.event, participants: Number(r.participants) }));
}

/** Завершает запланированную или идущую игру. false — её уже завершили или отменили. */
export async function finishGameEvent(db: Db, eventId: number): Promise<boolean> {
  const [result] = await db
    .update(gameEvents)
    .set({ status: "FINISHED", finishedAt: nowIso() })
    .where(and(eq(gameEvents.id, eventId), inArray(gameEvents.status, ["SCHEDULED", "STARTED"])));
  return result.affectedRows > 0;
}

/** Завершённые игры, пост которых ещё не удалён. */
export async function finishedGameEvents(db: Db): Promise<GameEventRow[]> {
  return db.select().from(gameEvents).where(eq(gameEvents.status, "FINISHED"));
}

/** Запоминает сообщения «начинается!» анонса, чтобы удалить их вместе с постом. */
export async function addGameEventNotices(db: Db, eventId: number, messageIds: string[]): Promise<void> {
  if (messageIds.length === 0) return;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ noticeIds: gameEvents.noticeIds })
      .from(gameEvents)
      .where(eq(gameEvents.id, eventId));
    const ids = [...gameNoticeIds(row?.noticeIds), ...messageIds].map((id) => BigInt(id));
    await tx
      .update(gameEvents)
      .set({ noticeIds: dumpsPy(ids) })
      .where(eq(gameEvents.id, eventId));
  });
}

export async function deleteGameEvent(db: Db, eventId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(gameParticipants).where(eq(gameParticipants.eventId, eventId));
    await tx.delete(gameEvents).where(eq(gameEvents.id, eventId));
  });
}

/** Записывает участника или снимает запись. true — теперь записан. */
export async function toggleGameParticipant(db: Db, eventId: number, userId: string): Promise<boolean> {
  const where = and(eq(gameParticipants.eventId, eventId), eq(gameParticipants.userId, userId));
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ userId: gameParticipants.userId })
      .from(gameParticipants)
      .where(where);
    if (current) {
      await tx.delete(gameParticipants).where(where);
      return false;
    }
    await tx.insert(gameParticipants).values({ eventId, userId, joinedAt: nowIso() });
    return true;
  });
}

export async function listGameParticipants(db: Db, eventId: number): Promise<string[]> {
  const rows = await db
    .select({ userId: gameParticipants.userId })
    .from(gameParticipants)
    .where(eq(gameParticipants.eventId, eventId))
    .orderBy(asc(gameParticipants.joinedAt));
  return rows.map((r) => r.userId);
}
