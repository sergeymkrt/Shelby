/**
 * Модуль wordfilter: проверка новых и изменённых сообщений на запрещённые слова (cogs/wordfilter.py).
 * Действия из /настройки → «Фильтр слов»: удалить, предупредить в ЛС, тайм-аут, сообщить руководству.
 * Не трогает ботов, руководство (в том числе владельца и «Администратор») и роли-исключения.
 */
import { charLength, Setting, sliceChars } from "@shelby/core";
import { getIdSetting, getIdsSetting } from "@shelby/db";
import { canModerate, resolveChannel, warningEmbed } from "@shelby/discord";
import { DiscordAPIError, Events, GuildMember, type Message, type PartialMessage } from "discord.js";
import { on, type BotContext, type Module } from "../framework/types";
import { applyStrike } from "../shared/automod";
import { filteredMessageIds, findMatch, getFilterSettings } from "../shared/wordfilter";

/** Как except disnake.HTTPException: ошибки Discord обрабатываем, остальное — наверх. */
function apiError(error: unknown): DiscordAPIError {
  if (error instanceof DiscordAPIError) return error;
  throw error;
}

function cutText(text: string, limit: number): string {
  return charLength(text) <= limit ? text : `${sliceChars(text, limit - 1)}…`;
}

async function isExempt(ctx: BotContext, member: GuildMember): Promise<boolean> {
  if (await canModerate(member, ctx.env)) return true;
  const exempt = await getIdsSetting(ctx.settings, Setting.WORD_FILTER_EXEMPT_ROLES);
  return member.roles.cache.some((role) => exempt.has(role.id));
}

async function alert(ctx: BotContext, message: Message, word: string, done: string[]): Promise<void> {
  const channel = await resolveChannel(
    ctx.client,
    await getIdSetting(ctx.settings, Setting.MANAGEMENT_ALERT_CHANNEL),
  );
  if (!channel) {
    done.push("канал руководства не настроен");
    return;
  }
  const embed = warningEmbed(
    "Фильтр слов",
    `${message.author.toString()} в ${message.channel.toString()}: «${word}»\n\n>>> ${cutText(message.content, 1500)}`,
  );
  if (!channel.isSendable()) throw new Error(`В канал ${channel.id} нельзя отправить сообщение`);
  try {
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    done.push("руководство уведомлено");
  } catch (error) {
    apiError(error);
    done.push("уведомление руководству не отправлено");
  }
}

export async function checkMessage(ctx: BotContext, message: Message, edited = false): Promise<void> {
  if (!message.guild || message.guild.id !== ctx.config.serverId || message.author.bot || !message.content)
    return;
  const member = message.member;
  if (!(member instanceof GuildMember)) return;
  const cfg = await getFilterSettings(ctx.settings);
  if (!cfg.enabled || cfg.words.length === 0) return;
  const word = findMatch(message.content, cfg.words);
  if (word === null || (await isExempt(ctx, member))) return;
  // Новое (веб-панель): каналы-исключения и предупреждение по ступеням наказаний.
  const raw = await ctx.settings.getSetting(Setting.WORD_FILTER);
  const extra = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const channelId = message.channel.isThread()
    ? (message.channel.parentId ?? message.channelId)
    : message.channelId;
  if (Array.isArray(extra.exempt_channels) && extra.exempt_channels.map(String).includes(channelId)) return;

  const done: string[] = [];
  if (cfg.delete) {
    filteredMessageIds.add(message.id);
    try {
      await message.delete();
      done.push("сообщение удалено");
    } catch (error) {
      if (apiError(error).status === 404) {
        done.push("сообщение уже удалено");
      } else {
        filteredMessageIds.delete(message.id);
        done.push("не удалось удалить сообщение (нет права «Управлять сообщениями»?)");
      }
    }
  }

  const minutes = cfg.timeout_minutes;
  if (minutes) {
    try {
      await member.timeout(minutes * 60_000, `Фильтр слов: «${word}»`);
      done.push(`тайм-аут ${minutes} мин.`);
    } catch (error) {
      apiError(error);
      done.push("тайм-аут не выдан (иерархия ролей или нет права «Тайм-аут»)");
    }
  }

  if (cfg.warn_dm) {
    const embed = warningEmbed(
      "Запрещённое слово",
      `Твоё сообщение в ${message.channel.toString()} содержит запрещённое слово «${word}».` +
        (cfg.delete ? " Сообщение удалено." : "") +
        (minutes ? `\nТайм-аут: ${minutes} мин.` : ""),
    );
    try {
      await member.send({ embeds: [embed] });
      done.push("предупреждение в ЛС");
    } catch (error) {
      apiError(error);
      done.push("ЛС закрыты");
    }
  }

  if (cfg.alert) await alert(ctx, message, word, done);
  if (extra.strike === true)
    done.push(...(await applyStrike(ctx, member, "badwords", `Запрещённое слово «${word}»`)));

  await ctx.logger.log("moderation", "word_filter_hit", {
    user: member,
    labels: { user: "Автор" },
    fields: [
      ["Канал", message.channel.toString(), true],
      ["Слово", `\`${cutText(word, 100)}\``, true],
      ["Действия", done.join(", ") || "только запись в лог", true],
      ["Сообщение", "```\n" + cutText(message.content, 1000).replaceAll("```", "`​``") + "\n```"],
    ],
    metadata: { "изменённое сообщение": edited ? "да" : null },
    jumpLink: cfg.delete ? null : message.url,
  });
}

export const wordfilterModule: Module = {
  name: "wordfilter",
  events: [
    on(Events.MessageCreate, "on_message", (ctx, message: Message) => checkMessage(ctx, message)),
    on(
      Events.MessageUpdate,
      "on_message_edit",
      async (ctx, before: Message | PartialMessage, after: Message) => {
        // disnake вызывает on_message_edit только для сообщения из кэша.
        if (before.partial || before.content === after.content) return;
        await checkMessage(ctx, after, true);
      },
    ),
  ],
};
