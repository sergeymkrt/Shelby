"use server";

import {
  checkContractReminders,
  checkReminder,
  DEFAULT_SERVER_TIMEZONE,
  describeSchedule,
  isTimezone,
  nextRun,
  parseSchedule,
  Setting,
  WEEKDAY_LABELS,
} from "@shelby/core";
import { canOpen } from "@shelby/core/site";
import {
  createReminder,
  deleteReminder,
  enqueueFamilyBotJob,
  getReminder,
  getSetting,
  saveFamilySettings,
  setReminderEnabled,
  updateReminder,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";
import { getViewer } from "./viewer";

export type ReminderResult = { ok: boolean; message: string };

const PATH = "/famq/bot/reminders";
const DENIED: ReminderResult = { ok: false, message: "Это могут только администраторы панели бота." };

async function admin(): Promise<string | null> {
  const viewer = await getViewer();
  return viewer.discordId && canOpen(viewer.access, "bot-admin") ? viewer.discordId : null;
}

async function timezone(): Promise<string> {
  const tz = await getSetting(getDb(), Setting.SERVER_TIMEZONE);
  return typeof tz === "string" && isTimezone(tz) ? tz : DEFAULT_SERVER_TIMEZONE;
}

/** Запись в лог «Напоминания» пишет бот (очередь заданий). */
async function done(actor: string, message: string, ok: string): Promise<ReminderResult> {
  await enqueueFamilyBotJob(getDb(), actor, {
    changes: [],
    effects: [],
    logs: [{ category: "reminders", action: "reminder_changed", message }],
  });
  revalidatePath(PATH);
  return { ok: true, message: ok };
}

const parseStored = (text: string) => {
  try {
    return parseSchedule(JSON.parse(text));
  } catch {
    return null;
  }
};

/** Создать (id = null) или изменить напоминание. Следующая отправка считается заново. */
export async function saveReminder(
  id: number | null,
  input: Record<string, unknown>,
): Promise<ReminderResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const res = checkReminder(input);
  if ("error" in res) return { ok: false, message: res.error };
  const v = res.value;
  const ctx = await loadFamilyCheckContext();
  if (v.channelId) {
    const ch = ctx.channels.get(v.channelId);
    if (!ch || ![0, 5, 15].includes(ch.type))
      return { ok: false, message: "Канал не найден на сервере семьи." };
  }
  if (v.userId && !ctx.members.has(v.userId)) return { ok: false, message: "Участник не найден на сервере." };
  for (const r of v.mentionRoles)
    if (!ctx.roles.has(r)) return { ok: false, message: "Роль для упоминания не найдена на сервере." };
  for (const u of v.mentionUsers)
    if (!ctx.members.has(u)) return { ok: false, message: "Участник для упоминания не найден на сервере." };

  const db = getDb();
  const now = new Date();
  const next = nextRun(v.schedule, now, await timezone());
  const enabled = input.enabled !== false;
  if (enabled && !next) return { ok: false, message: "Время разового напоминания уже прошло." };
  const row = {
    title: v.title,
    text: v.text,
    color: v.color,
    target: v.target,
    channelId: v.channelId,
    userId: v.userId,
    mentionRoles: v.mentionRoles.length ? JSON.stringify(v.mentionRoles) : null,
    mentionUsers: v.mentionUsers.length ? JSON.stringify(v.mentionUsers) : null,
    schedule: JSON.stringify(v.schedule),
    enabled: enabled ? 1 : 0,
    nextAt: enabled ? (next?.toISOString() ?? null) : null,
  };
  const where = v.target === "dm" ? `ЛС <@${v.userId}>` : `<#${v.channelId}>`;
  const text = `«${v.title}»: ${describeSchedule(v.schedule)}, ${where}${enabled ? "" : ", выключено"}`;
  if (id === null) {
    const newId = await createReminder(db, actor, row, now);
    return done(actor, `Новое напоминание #${newId} ${text}`, "Напоминание создано.");
  }
  if (!(await updateReminder(db, id, row, now))) return { ok: false, message: "Напоминание не найдено." };
  return done(actor, `Напоминание #${id} ${text}`, "Сохранено.");
}

/** Включить или выключить. */
export async function toggleReminder(id: number, enabled: boolean): Promise<ReminderResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const db = getDb();
  const row = await getReminder(db, id);
  if (!row) return { ok: false, message: "Напоминание не найдено." };
  const schedule = parseStored(row.schedule);
  const next = enabled && schedule ? nextRun(schedule, new Date(), await timezone()) : null;
  if (enabled && !next)
    return { ok: false, message: "Время разового напоминания уже прошло: измените дату." };
  await setReminderEnabled(db, id, enabled, next?.toISOString() ?? null);
  return done(
    actor,
    `Напоминание #${id} «${row.title}» ${enabled ? "включено" : "выключено"}`,
    enabled ? "Включено." : "Выключено.",
  );
}

/** Отправить включённое напоминание сейчас (бот отправит в течение 30 секунд), расписание не меняется. */
export async function sendReminderNow(id: number): Promise<ReminderResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const db = getDb();
  const row = await getReminder(db, id);
  if (!row) return { ok: false, message: "Напоминание не найдено." };
  if (!row.enabled) return { ok: false, message: "Сначала включите напоминание." };
  await setReminderEnabled(db, id, true, new Date().toISOString());
  return done(
    actor,
    `Напоминание #${id} «${row.title}» отправлено вручную`,
    "Бот отправит его в течение 30 секунд.",
  );
}

export async function removeReminder(id: number): Promise<ReminderResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const db = getDb();
  const row = await getReminder(db, id);
  if (!row || !(await deleteReminder(db, id))) return { ok: false, message: "Напоминание не найдено." };
  return done(actor, `Удалено напоминание #${id} «${row.title}»`, "Удалено.");
}

/** Напоминания сдать контракт: настройка `contract_reminders`. */
export async function saveContractReminders(input: Record<string, unknown>): Promise<ReminderResult> {
  const actor = await admin();
  if (!actor) return DENIED;
  const res = checkContractReminders(input);
  if ("error" in res) return { ok: false, message: res.error };
  const v = res.value;
  await saveFamilySettings(getDb(), actor, [{ key: Setting.CONTRACT_REMINDERS, value: v }], {
    changes: [
      `Напоминания о контрактах: ${v.enabled ? "включены" : "выключены"}, дедлайн ${WEEKDAY_LABELS[v.weekday - 1]} ${v.time}, за ${v.before.join(", ")} ч`,
    ],
    effects: [],
  });
  revalidatePath(PATH);
  return { ok: true, message: "Сохранено." };
}
