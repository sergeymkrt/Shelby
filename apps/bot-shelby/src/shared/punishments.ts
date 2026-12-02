/**
 * Наказания и баллы: настройки раздела «Наказания и баллы» и уведомление о малом числе баллов
 * (utils/punishments.py старого бота; выговоры переносятся вместе с модулем moderation).
 */
import { BOT_NAME, COLORS, Setting, warningPages } from "@shelby/core";
import { changePoints, getIdSetting, getIdsSetting, getUser, listActiveWarnings, toId } from "@shelby/db";
import { baseEmbed, discordErrorText, warningEmbed } from "@shelby/discord";
import { DiscordAPIError, type Message } from "discord.js";
import type { BotContext } from "../framework/types";

/** Ключи Setting.PUNISHMENTS и значения по умолчанию. low_points = null — уведомление выключено. */
export const PUNISH_DEFAULTS = {
  start_points: 100,
  contract_points: 0,
  warn_points: 0,
  low_points: null as number | null,
  warn_alert: 3,
};

export type PunishSettings = typeof PUNISH_DEFAULTS;

export const PUNISH_LABELS: Record<keyof PunishSettings, string> = {
  start_points: "Баллы при вступлении",
  contract_points: "Баллы за одобренный контракт",
  warn_points: "Списать баллов за выговор",
  low_points: "Порог «мало баллов»",
  warn_alert: "Выговоров до уведомления руководству",
};

/** Настройки наказаний с дефолтами. Числа целые, low_points может быть null. */
export async function getPunishSettings(ctx: BotContext): Promise<PunishSettings> {
  const raw = (await ctx.settings.getSetting(Setting.PUNISHMENTS)) || {};
  const result = { ...PUNISH_DEFAULTS };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const key of Object.keys(PUNISH_DEFAULTS) as (keyof PunishSettings)[]) {
      const value = (raw as Record<string, unknown>)[key];
      if (typeof value === "number" && Number.isInteger(value) && value >= 0)
        (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

/** Баланс опустился до порога или ниже именно сейчас (раньше был выше). */
export function crossedLow(old: number, next: number, threshold: number | null): boolean {
  return threshold !== null && old > threshold && threshold >= next;
}

/** Если баланс только что опустился до порога, тегает выбранные роли в канале уведомлений. */
export async function checkLowPoints(
  ctx: BotContext,
  userId: string,
  old: number,
  next: number,
): Promise<void> {
  const threshold = (await getPunishSettings(ctx)).low_points;
  if (!crossedLow(old, next, threshold)) return;
  const channelId =
    (await getIdSetting(ctx.settings, Setting.PUNISH_ALERT_CHANNEL)) ??
    (await getIdSetting(ctx.settings, Setting.MANAGEMENT_ALERT_CHANNEL));
  const channel = channelId ? ctx.client.channels.cache.get(channelId) : undefined;
  if (!channel?.isSendable()) {
    await ctx.logger.log("errors", "alert_failed", {
      user: userId,
      message: "Мало баллов у участника, но канал уведомлений не задан (`/настройки` → «Наказания и баллы»).",
    });
    return;
  }
  const roleIds = [...(await getIdsSetting(ctx.settings, Setting.LOW_POINTS_ROLES))].sort((a, b) =>
    BigInt(a) < BigInt(b) ? -1 : 1,
  );
  const content = roleIds.map((id) => `<@&${id}>`).join(" ") || undefined;
  const embed = warningEmbed(
    "📉 Мало баллов",
    `У участника <@${userId}> осталось **${next}** баллов (порог ${threshold}, было ${old}).\n` +
      "Стоит последить за ним и поговорить.",
  );
  try {
    await channel.send({ content, embeds: [embed], allowedMentions: { parse: ["roles", "everyone"] } });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "alert_failed", {
      user: userId,
      message: `Уведомление о малом числе баллов: ${discordErrorText(error)}`,
    });
    return;
  }
  await ctx.logger.log("points", "low_points_alert", {
    user: userId,
    target: userId,
    message: `Мало баллов: ${next} (порог ${threshold})`,
    metadata: { было: old, стало: next },
  });
}

/** Списывает баллы за выговор по настройке (не ниже нуля). null — списывать нечего или дела нет. */
export async function chargeWarning(
  ctx: BotContext,
  userId: string,
  actorId: string,
  warningId: number,
): Promise<[number, number] | null> {
  const amount = (await getPunishSettings(ctx)).warn_points;
  const row = await getUser(ctx.db, userId);
  if (!amount || row === null) return null;
  if (row.points === null)
    throw new TypeError(
      "int() argument must be a string, a bytes-like object or a real number, not 'NoneType'",
    );
  const delta = -Math.min(amount, Math.max(row.points, 0));
  if (!delta) return null;
  const [old, next] = await changePoints(ctx.db, userId, actorId, { delta, reason: `Выговор #${warningId}` });
  await ctx.logger.log("points", "points_removed", {
    user: userId,
    actor: actorId,
    target: userId,
    message: `${old} → ${next} (${next - old < 0 ? next - old : `+${next - old}`}) за выговор #${warningId}`,
    metadata: { было: old, стало: next },
  });
  await checkLowPoints(ctx, userId, old, next);
  return [old, next];
}

/** Обновляет список активных выговоров в канале (если он задан). Возвращает текст проблемы или null. */
export async function refreshWarningsList(ctx: BotContext): Promise<string | null> {
  const channelId = await getIdSetting(ctx.settings, Setting.WARNINGS_CHANNEL);
  const rawChannel = await ctx.settings.getSetting(Setting.WARNINGS_CHANNEL);
  const channel = channelId ? ctx.client.channels.cache.get(channelId) : undefined;
  if (!channel || !channel.isSendable() || !("messages" in channel)) {
    return rawChannel ? "канал списка выговоров недоступен" : null;
  }

  const rows = await listActiveWarnings(ctx.db);
  const pages = warningPages(rows);
  const oldIds = [...idsListFromSetting(await ctx.settings.getSetting(Setting.WARNINGS_MESSAGES, []))];
  const newIds: string[] = [];
  try {
    for (const [index, text] of pages.entries()) {
      const title =
        `⚠️ Активные выговоры ${BOT_NAME}` + (pages.length > 1 ? ` (${index + 1}/${pages.length})` : "");
      const embed = baseEmbed(title, text, COLORS.warning).setFooter({
        text: `Активных: ${rows.length} · обновлено`,
      });
      let message: Message | null = null;
      if (index < oldIds.length) {
        try {
          message = await channel.messages.fetch(oldIds[index]!);
          await message.edit({ embeds: [embed], allowedMentions: { parse: [] } });
        } catch (error) {
          if (!(error instanceof DiscordAPIError && error.status === 404)) throw error;
          message = null;
        }
      }
      if (message === null) message = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
      newIds.push(message.id);
    }
    for (const messageId of oldIds.slice(pages.length)) {
      try {
        await channel.messages.delete(messageId);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
    }
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `не удалось обновить список в ${channel.toString()}: ${discordErrorText(error)}`;
  } finally {
    if (newIds.length > 0) await ctx.settings.setSetting(Setting.WARNINGS_MESSAGES, newIds);
  }
  return null;
}

/** [int(i) for i in value if str(i).isdigit()] — порядок важен (сообщения идут по страницам). */
function idsListFromSetting(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => toId(v)).filter((v): v is string => v !== null);
}
