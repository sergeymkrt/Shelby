/**
 * Чёрный список: карточка записи, уведомление персонала и список в канале (utils/blacklist.py).
 * Используют модуль blacklist, верификация и панель /настройки.
 */
import {
  BOT_NAME,
  charLength,
  COLORS,
  entryWho,
  listPages,
  pyTruthy,
  Setting,
  sliceChars,
} from "@shelby/core";
import { getIdSetting, getIdsSetting, listBlacklist, type BlacklistRow } from "@shelby/db";
import { baseEmbed, discordErrorText } from "@shelby/discord";
import { DiscordAPIError, type EmbedBuilder, type GuildMember, type User } from "discord.js";
import type { BotContext } from "../framework/types";
import { refreshListMessages } from "./listMessages";

const first1024 = (text: string) => sliceChars(text, 1024);

/** Полная карточка записи: для руководства, с причиной и доказательствами. */
export function entryEmbed(entry: BlacklistRow, title?: string): EmbedBuilder {
  const embed = baseEmbed(title ?? `Чёрный список · запись #${entry.id}`, "", COLORS.black);
  embed.addFields(
    { name: "Статик", value: entry.static ? `\`${entry.static}\`` : "—", inline: true },
    {
      name: "Discord",
      value: entry.discordId ? `<@${entry.discordId}> (\`${entry.discordId}\`)` : "—",
      inline: true,
    },
    { name: "Внёс", value: `<@${entry.addedBy}>`, inline: true },
    { name: "Причина", value: first1024(entry.reason), inline: false },
  );
  if (entry.evidence)
    embed.addFields({ name: "Доказательства", value: first1024(entry.evidence), inline: false });
  if (entry.updatedBy) embed.addFields({ name: "Изменил", value: `<@${entry.updatedBy}>`, inline: true });
  if (!entry.active) {
    embed.addFields({
      name: "Вынесен",
      value: `<@${entry.removedBy}>` + (entry.removeReason ? `: ${entry.removeReason}` : ""),
      inline: false,
    });
  }
  return embed;
}

/**
 * Уведомление руководству и рекрутёрам: человек из ЧС зашёл на сервер или подал заявку.
 * Здесь причина видна: канал уведомлений — для персонала.
 */
export async function notifyStaff(
  ctx: BotContext,
  user: User | GuildMember,
  entries: BlacklistRow[],
  what: string,
  jumpUrl: string | null = null,
): Promise<void> {
  const channelId =
    (await getIdSetting(ctx.settings, Setting.BLACKLIST_NOTIFY_CHANNEL)) ??
    (await getIdSetting(ctx.settings, Setting.MANAGEMENT_ALERT_CHANNEL));
  const channel = channelId ? ctx.client.channels.cache.get(channelId) : undefined;
  if (!channel?.isSendable()) {
    await ctx.logger.log("errors", "alert_failed", {
      user,
      message: `Человек из ЧС: ${what}, но канал уведомлений не задан (\`/настройки\` → «Чёрный список»).`,
    });
    return;
  }

  const tag = "user" in user ? user.user.tag : user.tag;
  const embed = baseEmbed(`⛔ Человек из чёрного списка: ${what}`, "", COLORS.black).setDescription(
    `${user.toString()} (\`${user.id}\`, ${tag})` + (jumpUrl ? `\n[Перейти](${jumpUrl})` : ""),
  );
  for (const entry of entries.slice(0, 5)) {
    const reason = charLength(entry.reason) <= 300 ? entry.reason : `${sliceChars(entry.reason, 299)}…`;
    embed.addFields({
      name: `Запись #${entry.id}`,
      value: first1024(`${entryWho(entry)}\n${reason}`),
      inline: false,
    });
  }

  let content: string | undefined;
  if (pyTruthy(await ctx.settings.getSetting(Setting.BLACKLIST_PING, true))) {
    const roleIds = new Set([
      ...(await getIdsSetting(ctx.settings, Setting.MANAGEMENT_ROLES)),
      ...(await getIdsSetting(ctx.settings, Setting.RECRUITER_ROLES)),
    ]);
    content =
      [...roleIds]
        .sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))
        .map((id) => `<@&${id}>`)
        .join(" ") || undefined;
  }
  try {
    await channel.send({
      content,
      embeds: [embed],
      allowedMentions: { parse: ["roles", "users", "everyone"] },
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "alert_failed", {
      user,
      message: `Уведомление о ЧС не отправлено: ${discordErrorText(error)}`,
    });
  }
  await ctx.logger.log("blacklist", "blacklist_hit", {
    user,
    message: `Человек из ЧС: ${what}`,
    metadata: { записи: entries.map((e) => `#${e.id}`).join(", ") },
    jumpLink: jumpUrl ?? "",
  });
}

/** Обновляет список в канале ЧС. Возвращает текст проблемы или null. */
export async function refreshBlacklist(ctx: BotContext): Promise<string | null> {
  const entries = await listBlacklist(ctx.db);
  const showReason = await ctx.settings.getSetting(Setting.BLACKLIST_SHOW_REASON, true);
  return refreshListMessages(ctx, {
    channelKey: Setting.BLACKLIST_CHANNEL,
    messagesKey: Setting.BLACKLIST_MESSAGES,
    pages: listPages(entries, pyTruthy(showReason)),
    title: `⛔ Чёрный список ${BOT_NAME}`,
    footer: `Записей: ${entries.length} · обновлено`,
    color: COLORS.black,
    unavailable: "канал списка ЧС не задан или недоступен",
  });
}
