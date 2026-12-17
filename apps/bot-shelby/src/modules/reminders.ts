/**
 * Модуль reminders: напоминания по расписанию и напоминания сдать контракт (веб-панель → «Напоминания»).
 * Новый модуль, у старого бота его не было. Команд нет: напоминания создают на сайте.
 *
 * Раз в 30 секунд: напоминания, которым пора (`next_at` ≤ сейчас), бот «забирает» (переносит `next_at` на
 * следующее время, только если его никто не изменил) и отправляет — в канал или в ЛС, с упоминаниями.
 * Пропущенное больше чем на час (бот был выключен) не отправляется: в напоминании пишется ошибка.
 * Напоминания о контрактах — в канал отчётов контрактов за выбранные часы до дедлайна.
 */
import {
  createConsoleLog,
  DEFAULT_SERVER_TIMEZONE,
  dueContractReminders,
  isTimezone,
  nextRun,
  parseContractReminders,
  parseSchedule,
  Setting,
  settingsFromRaw,
  sliceChars,
} from "@shelby/core";
import { claimReminder, dueReminders, finishReminder, type ReminderRow } from "@shelby/db";
import { baseEmbed, discordErrorText, infoColor } from "@shelby/discord";
import { DiscordAPIError } from "discord.js";
import type { BotContext, Module } from "../framework/types";

const log = createConsoleLog("shelby");
const TICK_MS = 30_000;
const LATE_MS = 60 * 60_000;

export async function serverTimezone(ctx: BotContext): Promise<string> {
  const raw = await ctx.settings.getSetting(Setting.SERVER_TIMEZONE);
  return typeof raw === "string" && isTimezone(raw) ? raw : DEFAULT_SERVER_TIMEZONE;
}

const ids = (raw: string | null): string[] => {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.map(String).filter((x) => /^\d{15,20}$/.test(x)) : [];
  } catch {
    return [];
  }
};

/** Отправить напоминание. Возвращает текст ошибки или null. */
export async function sendReminder(ctx: BotContext, row: ReminderRow): Promise<string | null> {
  const roles = ids(row.mentionRoles);
  const users = ids(row.mentionUsers);
  const content = [...roles.map((r) => `<@&${r}>`), ...users.map((u) => `<@${u}>`)].join(" ") || undefined;
  const embed = baseEmbed(sliceChars(row.title, 256), sliceChars(row.text, 4000), row.color ?? infoColor());
  const payload = { content, embeds: [embed], allowedMentions: { roles, users } };
  try {
    if (row.target === "dm") {
      if (!row.userId) return "не выбран получатель";
      const user = await ctx.client.users.fetch(row.userId);
      await user.send(payload);
      return null;
    }
    const channel = row.channelId ? await ctx.client.channels.fetch(row.channelId).catch(() => null) : null;
    if (!channel?.isSendable()) return "канал не найден или в него нельзя писать";
    await channel.send(payload);
    return null;
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return discordErrorText(error);
  }
}

export async function runReminders(ctx: BotContext, now = new Date()): Promise<number> {
  const tz = await serverTimezone(ctx);
  let sent = 0;
  for (const row of await dueReminders(ctx.db, now)) {
    const schedule = parseSchedule(safeJson(row.schedule));
    const next = schedule ? nextRun(schedule, now, tz) : null;
    if (!(await claimReminder(ctx.db, row, next?.toISOString() ?? null))) continue;
    if (now.getTime() - Date.parse(row.nextAt!) > LATE_MS) {
      await finishReminder(ctx.db, row.id, "пропущено: бот был недоступен в это время", now);
      continue;
    }
    const error = await sendReminder(ctx, row);
    await finishReminder(ctx.db, row.id, error, now);
    if (error) {
      await ctx.logger.log("errors", "reminder_error", {
        message: `Напоминание #${row.id} «${row.title}» не отправлено: ${error}`,
      });
    } else {
      sent++;
      await ctx.logger.log("reminders", "reminder_sent", {
        message: `Напоминание #${row.id} «${row.title}»`,
        metadata: { куда: row.target === "dm" ? `ЛС <@${row.userId}>` : `<#${row.channelId}>` },
      });
    }
  }
  return sent;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Напоминания сдать контракт: в канал отчётов контрактов. Проверенный момент — в настройке (без повторов). */
export async function runContractReminders(ctx: BotContext, now = new Date()): Promise<number> {
  const c = parseContractReminders(await ctx.settings.getSetting(Setting.CONTRACT_REMINDERS));
  const raw = await ctx.settings.getSetting(Setting.CONTRACT_REMINDERS_SENT);
  const since = typeof raw === "string" && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : now;
  await ctx.settings.setSetting(Setting.CONTRACT_REMINDERS_SENT, now.toISOString());
  if (!c.enabled) return 0;
  // Не досылаем старое после долгого простоя: окно — не больше часа.
  const from = new Date(Math.max(since.getTime(), now.getTime() - LATE_MS));
  const due = dueContractReminders(c, from, now, await serverTimezone(ctx));
  if (!due.length) return 0;
  const channelId = settingsFromRaw(await ctx.settings.getSetting(Setting.CONTRACTS)).report_channel_id;
  const channel = channelId ? await ctx.client.channels.fetch(channelId).catch(() => null) : null;
  let sent = 0;
  for (const d of due) {
    const vars: Record<string, string> = {
      left: `${d.hours} ч`,
      deadline: `<t:${Math.floor(d.deadline.getTime() / 1000)}:F>`,
    };
    const fill = (t: string) => t.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
    if (!channel?.isSendable()) {
      await ctx.logger.log("errors", "reminder_error", {
        message: "Напоминание о контрактах не отправлено: канал отчётов не задан или недоступен",
      });
      return sent;
    }
    try {
      await channel.send({
        embeds: [baseEmbed(sliceChars(fill(c.title), 256), sliceChars(fill(c.text), 4000))],
      });
      sent++;
      await ctx.logger.log("reminders", "contract_reminder_sent", { message: `За ${d.hours} ч до дедлайна` });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      await ctx.logger.log("errors", "reminder_error", {
        message: `Напоминание о контрактах не отправлено: ${discordErrorText(error)}`,
      });
    }
  }
  return sent;
}

async function tick(ctx: BotContext): Promise<void> {
  try {
    await runReminders(ctx);
    await runContractReminders(ctx);
  } catch (error) {
    log.error("Напоминания: сбой проверки", error);
  }
}

export const remindersModule: Module = {
  name: "reminders",
  loops: [{ cog: "Reminders", name: "reminders_tick", intervalMs: TICK_MS, run: tick }],
};
