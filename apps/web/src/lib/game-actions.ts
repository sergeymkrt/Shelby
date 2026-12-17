"use server";

import { parseIso, sanitizeSingleLine } from "@shelby/core";
import { canOpen, type GameDiscordAction } from "@shelby/core/site";
import {
  addGame,
  deleteGame,
  enqueueFamilyBotJob,
  getGame,
  getGameByName,
  getGameEvent,
  updateGame,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";
import { getViewer } from "./viewer";

export type GameResult = { ok: boolean; message: string };

const PATH = "/famq/bot/fun";
const DENIED: GameResult = { ok: false, message: "Это могут только администраторы панели бота." };
const MAX_AHEAD_MS = 30 * 24 * 3_600_000;

async function admin(): Promise<string | null> {
  const viewer = await getViewer();
  return viewer.discordId && canOpen(viewer.access, "bot-admin") ? viewer.discordId : null;
}

/** Как `validUrl` в модуле games: http(s) без пробелов. */
const validUrl = (raw: string) => {
  const url = raw.trim();
  return (url.startsWith("http://") || url.startsWith("https://")) && !url.includes(" ") ? url : null;
};

async function job(actor: string, message: string, games?: GameDiscordAction[]): Promise<void> {
  await enqueueFamilyBotJob(getDb(), actor, {
    changes: [],
    effects: [],
    logs: message ? [{ category: "games", action: "game_settings", message }] : [],
    ...(games ? { games } : {}),
  });
  revalidatePath(PATH);
}

/** Добавить (id = null) или изменить игру: название, картинка, роль, канал анонсов. */
export async function saveGame(
  id: number | null,
  input: { name: string; imageUrl: string; roleId: string; channelId: string },
): Promise<GameResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const name = sanitizeSingleLine(input.name, 100);
  if (!name) return { ok: false, message: "Название не может быть пустым." };
  const image = input.imageUrl.trim() ? validUrl(input.imageUrl) : null;
  if (input.imageUrl.trim() && !image)
    return { ok: false, message: "Картинка — ссылка, начинается с https://" };
  const ctx = await loadFamilyCheckContext();
  const roleId = input.roleId || null;
  const channelId = input.channelId || null;
  if (roleId && !ctx.roles.has(roleId)) return { ok: false, message: "Роль не найдена на сервере семьи." };
  if (channelId) {
    const ch = ctx.channels.get(channelId);
    if (!ch || ![0, 5, 15].includes(ch.type))
      return { ok: false, message: "Канал не найден на сервере семьи." };
  }
  const db = getDb();
  const clash = await getGameByName(db, name.toLowerCase());
  if (clash && clash.id !== id) return { ok: false, message: `Игра «${name}» уже есть.` };
  const text = `Игра «${name}»: картинка ${image || "нет"}, роль ${roleId ? `<@&${roleId}>` : "нет"}, канал ${channelId ? `<#${channelId}>` : "где вызвана команда"}`;
  if (id === null) {
    const newId = await addGame(db, name, image);
    await updateGame(db, newId, { roleId, channelId });
    await job(actor, text);
    return { ok: true, message: `Игра «${name}» добавлена.` };
  }
  if (!(await getGame(db, id))) return { ok: false, message: "Игра не найдена." };
  await updateGame(db, id, { name, imageUrl: image, roleId, channelId });
  await job(actor, text);
  return { ok: true, message: "Сохранено." };
}

export async function toggleGame(id: number, enabled: boolean): Promise<GameResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const db = getDb();
  const game = await getGame(db, id);
  if (!game) return { ok: false, message: "Игра не найдена." };
  await updateGame(db, id, { enabled: enabled ? 1 : 0 });
  await job(actor, `Игра «${game.name}» ${enabled ? "включена" : "выключена"}`);
  return { ok: true, message: enabled ? "Включена." : "Выключена: в /игра её больше нет." };
}

export async function removeGame(id: number): Promise<GameResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const db = getDb();
  const game = await getGame(db, id);
  if (!game) return { ok: false, message: "Игра не найдена." };
  await deleteGame(db, id);
  await job(actor, `Игра «${game.name}» удалена`);
  return { ok: true, message: "Удалена. Опубликованные анонсы остались." };
}

/** «YYYY-MM-DDTHH:MM» по Москве → ISO с +03:00 или ошибка. */
function startsAt(local: string): { iso: string } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return { error: "Укажите дату и время начала." };
  const iso = `${local}:00+03:00`;
  const at = parseIso(iso);
  if (!at) return { error: "Такой даты не бывает." };
  const now = Date.now();
  if (at.getTime() <= now) return { error: "Это время уже прошло." };
  if (at.getTime() - now > MAX_AHEAD_MS)
    return { error: "Анонс можно сделать не больше чем на 30 дней вперёд." };
  return { iso };
}

/** Опубликовать анонс от имени администратора: бот выложит его в канал игры. */
export async function announceGame(gameId: number, local: string, extra: string): Promise<GameResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const game = await getGame(getDb(), gameId);
  if (!game) return { ok: false, message: "Игра не найдена." };
  if (!game.enabled) return { ok: false, message: "Игра выключена." };
  if (!game.channelId)
    return { ok: false, message: "У игры не задан канал анонсов: задайте его во вкладке «Игры»." };
  const at = startsAt(local);
  if ("error" in at) return { ok: false, message: at.error };
  const text = extra.replace(/\r\n/g, "\n").trim();
  if ([...text].length > 1000) return { ok: false, message: "Дополнительно — до 1000 символов." };
  await job(actor, "", [{ op: "announce", gameId, startsAt: at.iso, extra: text || null }]);
  return { ok: true, message: "Бот опубликует анонс в течение нескольких секунд." };
}

/** Перенести, отменить или завершить анонс. */
export async function changeGameEvent(
  eventId: number,
  op: "reschedule" | "cancel" | "finish",
  local = "",
): Promise<GameResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const event = await getGameEvent(getDb(), eventId);
  if (!event) return { ok: false, message: "Анонс не найден." };
  if (op === "reschedule") {
    if (event.status !== "SCHEDULED") return { ok: false, message: "Игра уже началась или отменена." };
    const at = startsAt(local);
    if ("error" in at) return { ok: false, message: at.error };
    await job(actor, "", [{ op, eventId, startsAt: at.iso }]);
  } else {
    if (op === "cancel" && event.status !== "SCHEDULED")
      return { ok: false, message: "Отменить можно только игру, которая ещё не началась." };
    if (op === "finish" && !["SCHEDULED", "STARTED"].includes(event.status))
      return { ok: false, message: "Игра уже завершена или отменена." };
    await job(actor, "", [{ op, eventId }]);
  }
  return { ok: true, message: "Бот выполнит это в течение нескольких секунд." };
}
