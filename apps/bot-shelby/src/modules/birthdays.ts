/**
 * Модуль birthdays: поздравления с днём рождения (cogs/birthdays.py).
 *
 * Раз в минуту планировщик проверяет: задан ли канал (/настройки → «Дни рождения»), наступило ли время
 * поздравления по Москве и не было ли сегодня рассылки. Дата последней рассылки хранится в настройках,
 * поэтому перезапуск бота не приводит к повторным поздравлениям, а если бот был выключен в назначенное
 * время, он поздравит, как только запустится (в тот же день).
 */
import {
  ageOn,
  COLORS,
  DEFAULT_BIRTHDAY_TEXT,
  DEFAULT_BIRTHDAY_TIME,
  fromIso,
  isBirthday,
  mskParts,
  parseTime,
  pyStr,
  renderBirthdayText,
  Setting,
  sliceChars,
} from "@shelby/core";
import { listBirthdays, toId } from "@shelby/db";
import { baseEmbed, discordErrorText, resolveChannel } from "@shelby/discord";
import { DiscordAPIError, type EmbedBuilder, type Guild, type GuildMember, type Message } from "discord.js";
import type { BotContext, Module } from "../framework/types";

async function birthdayText(ctx: BotContext): Promise<string> {
  return pyStr((await ctx.settings.getSetting(Setting.BIRTHDAY_TEXT)) || DEFAULT_BIRTHDAY_TEXT);
}

async function birthdayTime(ctx: BotContext): Promise<string> {
  return parseTime((await ctx.settings.getSetting(Setting.BIRTHDAY_TIME)) || "") ?? DEFAULT_BIRTHDAY_TIME;
}

/** [текст сообщения с упоминанием, эмбед поздравления] (build_greeting). */
export function buildGreeting(
  template: string,
  member: GuildMember,
  age: number | null,
  guild: Guild,
): [string, EmbedBuilder] {
  const text = renderBirthdayText(
    template,
    { mention: member.toString(), displayName: member.displayName },
    age,
    guild.name,
  );
  const embed = baseEmbed("🎂 С днём рождения!", sliceChars(text, 4000), COLORS.success);
  embed.setThumbnail(member.displayAvatarURL());
  return [member.toString(), embed];
}

export async function runOnce(ctx: BotContext, now: Date): Promise<void> {
  const channelId = await ctx.settings.getSetting(Setting.BIRTHDAY_CHANNEL);
  const msk = mskParts(now);
  if (!channelId || msk.time < (await birthdayTime(ctx))) return;
  const today = { year: msk.year, month: msk.month, day: msk.day };
  if ((await ctx.settings.getSetting(Setting.BIRTHDAY_LAST_DATE)) === msk.date) return;
  // Отмечаем день до отправки: ошибка в середине рассылки не должна приводить к повторам.
  await ctx.settings.setSetting(Setting.BIRTHDAY_LAST_DATE, msk.date);

  const guild = ctx.client.guilds.cache.get(ctx.config.serverId);
  const channel = await resolveChannel(ctx.client, toId(channelId));
  if (!guild || !channel || !("send" in channel)) {
    await ctx.logger.log("errors", "birthday_error", {
      message: "Канал поздравлений не найден: `/настройки` → «Дни рождения».",
    });
    return;
  }

  const template = await birthdayText(ctx);
  for (const row of await listBirthdays(ctx.db)) {
    const birthday = fromIso(row.birthday);
    if (birthday === null || !isBirthday(birthday, today)) continue;
    const member = guild.members.cache.get(row.discordId);
    if (!member) continue; // дело активно, но человек уже не на сервере
    const age = ageOn(birthday, today);
    const [content, embed] = buildGreeting(template, member, age, guild);
    let message: Message;
    try {
      message = await channel.send({ content, embeds: [embed], allowedMentions: { users: [member.id] } });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      await ctx.logger.log("errors", "birthday_error", {
        user: member,
        message: `Поздравление не отправлено в ${channel.toString()}: ${discordErrorText(error)}`,
      });
      continue;
    }
    await ctx.logger.log("members", "birthday_greeted", {
      user: member,
      target: member,
      message: age ? `Поздравлен с днём рождения (${age})` : "Поздравлен с днём рождения",
      jumpLink: message.url,
    });
  }
}

export const birthdaysModule: Module = {
  name: "birthdays",
  loops: [
    {
      cog: "Birthdays",
      name: "scheduler",
      intervalMs: 60_000,
      run: async (ctx) => {
        try {
          await runOnce(ctx, new Date());
        } catch (error) {
          await ctx.logger.logException("event_error", error, { message: "Поздравления с днём рождения" });
        }
      },
    },
  ],
};
