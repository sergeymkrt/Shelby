/** Временные голосовые каналы и их владельцы (database/tempvoice.py старого бота). */
import { eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { tempVoiceChannels as tv } from "../schema";

export type TempVoiceRow = typeof tv.$inferSelect;

/** Регистрирует временный канал. Если запись уже есть, перезаписывает владельца и время. */
export async function addTempVoice(db: Db, channelId: string, ownerId: string): Promise<void> {
  const changes = { ownerId, createdAt: nowIso() };
  await db
    .insert(tv)
    .values({ channelId, ...changes })
    .onDuplicateKeyUpdate({ set: changes });
}

export async function getTempVoice(db: Db, channelId: string): Promise<TempVoiceRow | null> {
  const [row] = await db.select().from(tv).where(eq(tv.channelId, channelId)).limit(1);
  return row ?? null;
}

export async function getTempVoiceByOwner(db: Db, ownerId: string): Promise<TempVoiceRow | null> {
  const [row] = await db.select().from(tv).where(eq(tv.ownerId, ownerId)).limit(1);
  return row ?? null;
}

export async function setTempVoiceOwner(db: Db, channelId: string, ownerId: string): Promise<void> {
  await db.update(tv).set({ ownerId }).where(eq(tv.channelId, channelId));
}

export async function deleteTempVoice(db: Db, channelId: string): Promise<void> {
  await db.delete(tv).where(eq(tv.channelId, channelId));
}

export async function listTempVoice(db: Db): Promise<TempVoiceRow[]> {
  return db.select().from(tv);
}
