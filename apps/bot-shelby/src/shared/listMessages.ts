/**
 * Список в канале из нескольких сообщений бота (выговоры, чёрный список): при каждом изменении сообщения
 * правятся на месте, недостающие досылаются, лишние удаляются; их ID хранятся в настройке.
 * Общая часть refresh_warnings_list и refresh_list старого бота.
 */
import { getIdSetting, toId } from "@shelby/db";
import { baseEmbed, discordErrorText } from "@shelby/discord";
import { DiscordAPIError, type Message } from "discord.js";
import type { BotContext } from "../framework/types";

export interface ListMessagesOptions {
  channelKey: string;
  messagesKey: string;
  pages: string[];
  /** Заголовок без номера страницы: «⚠️ Активные выговоры Shelby». */
  title: string;
  footer: string;
  color: number;
  /** Текст, если канал задан, но недоступен. */
  unavailable: string;
}

/** Обновляет список. Возвращает текст проблемы или null. */
export async function refreshListMessages(
  ctx: BotContext,
  options: ListMessagesOptions,
): Promise<string | null> {
  const raw = await ctx.settings.getSetting(options.channelKey);
  const channelId = await getIdSetting(ctx.settings, options.channelKey);
  const channel = channelId ? ctx.client.channels.cache.get(channelId) : undefined;
  if (!channel || !channel.isSendable() || !("messages" in channel)) return raw ? options.unavailable : null;

  const stored = await ctx.settings.getSetting(options.messagesKey, []);
  const oldIds = (Array.isArray(stored) ? stored : []).map(toId).filter((id): id is string => id !== null);
  const { pages } = options;
  const newIds: string[] = [];
  try {
    for (const [index, text] of pages.entries()) {
      const title = options.title + (pages.length > 1 ? ` (${index + 1}/${pages.length})` : "");
      const embed = baseEmbed(title, text, options.color).setFooter({ text: options.footer });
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
    if (newIds.length > 0) await ctx.settings.setSetting(options.messagesKey, newIds);
  }
  return null;
}
