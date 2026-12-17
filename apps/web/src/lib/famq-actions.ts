"use server";

import { canOpen } from "@shelby/core/site";
import { enqueueFamilyBotJob, getGameEvent, toggleGameParticipant } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export type SignupResult = { ok: boolean; message: string; joined?: boolean };

/**
 * Записаться на игру или снять запись (Е5) — то же, что кнопка «Записаться» под анонсом: та же таблица
 * участников, бот перерисовывает пост (`refresh`) и тегнет записавшихся при старте.
 */
export async function toggleGameSignup(eventId: number): Promise<SignupResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !canOpen(viewer.access, "family"))
    return { ok: false, message: "Записываться могут участники семьи." };
  if (!Number.isInteger(eventId) || eventId <= 0) return { ok: false, message: "Игра не найдена." };
  const db = getDb();
  const event = await getGameEvent(db, eventId);
  if (!event || event.status !== "SCHEDULED") return { ok: false, message: "Запись на эту игру закрыта." };
  const joined = await toggleGameParticipant(db, eventId, me);
  await enqueueFamilyBotJob(db, me, { changes: [], effects: [], games: [{ op: "refresh", eventId }] });
  revalidatePath("/famq/events");
  revalidatePath("/famq/home");
  return {
    ok: true,
    joined,
    message: joined ? "Ты записан. Бот тегнет тебя, когда игра начнётся." : "Запись снята.",
  };
}
