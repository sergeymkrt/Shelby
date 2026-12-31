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
  birthdayGifUrl,
  COLORS,
  DEFAULT_BIRTHDAY_TEXT,
  DEFAULT_BIRTHDAY_TIME,
  fromIso,
  isBirthday,
  mskParts,
  parseBirthdayUsed,
  parseTime,
  pickGreeting,
  pyStr,
  renderBirthdayText,
  Setting,
  sliceChars,
  type BirthdayPick,
} from "@shelby/core";
import { listBirthdays, toId } from "@shelby/db";
import { baseEmbed, discordErrorText, resolveChannel } from "@shelby/discord";
import {
  DiscordAPIError,
  Events,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type Message,
} from "discord.js";
import { on, type BotContext, type Module } from "../framework/types";

export async function birthdayText(ctx: BotContext): Promise<string> {
  return pyStr((await ctx.settings.getSetting(Setting.BIRTHDAY_TEXT)) || DEFAULT_BIRTHDAY_TEXT);
}

export async function birthdayTime(ctx: BotContext): Promise<string> {
  return parseTime((await ctx.settings.getSetting(Setting.BIRTHDAY_TIME)) || "") ?? DEFAULT_BIRTHDAY_TIME;
}

/** [текст сообщения с упоминанием, эмбед поздравления] (build_greeting): шаблон, пожелание и гифка. */
export function buildGreeting(
  template: string,
  member: GuildMember,
  age: number | null,
  guild: Guild,
  pick: Pick<BirthdayPick, "wish" | "gif">,
): [string, EmbedBuilder] {
  const text = renderBirthdayText(
    template,
    { mention: member.toString(), displayName: member.displayName },
    age,
    guild.name,
  );
  const embed = baseEmbed("🎂 С днём рождения!", `${sliceChars(text, 3500)}\n\n${pick.wish}`, COLORS.success);
  embed.setThumbnail(member.displayAvatarURL());
  embed.setImage(birthdayGifUrl(pick.gif));
  return [member.toString(), embed];
}

/** Гифку удалили с Giphy. Любая другая ошибка — не повод остаться без гифки: её загружает Discord, а не бот. */
async function gifGone(id: string): Promise<boolean> {
  try {
    const response = await fetch(birthdayGifUrl(id), { method: "HEAD", signal: AbortSignal.timeout(5000) });
    return response.status === 404 || response.status === 410;
  } catch {
    return false;
  }
}

/** Случайные пожелание и гифка, которых ещё не было; выбор сразу запоминается. */
async function nextGreeting(ctx: BotContext): Promise<BirthdayPick> {
  let used = parseBirthdayUsed(await ctx.settings.getSetting(Setting.BIRTHDAY_USED));
  let pick = pickGreeting(used);
  for (let i = 0; i < 3 && (await gifGone(pick.gif)); i++) {
    used = { wishes: used.wishes, gifs: pick.used.gifs };
    pick = pickGreeting(used);
  }
  await ctx.settings.setSetting(Setting.BIRTHDAY_USED, pick.used);
  return pick;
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
    const [content, embed] = buildGreeting(template, member, age, guild, await nextGreeting(ctx));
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

/** Миллисекунды до ближайшего времени поздравления (HH:MM по Москве), строго в будущем. */
export function msUntilNext(time: string, now: Date): number {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const msk = mskParts(now);
  // Полночь сегодняшних московских суток в UTC: МСК = UTC+3.
  const target = Date.UTC(msk.year, msk.month - 1, msk.day, hour - 3, minute);
  const day = 86_400_000;
  return target > now.getTime() ? target - now.getTime() : target + day - now.getTime();
}

async function check(ctx: BotContext): Promise<void> {
  try {
    await runOnce(ctx, new Date());
  } catch (error) {
    await ctx.logger.logException("event_error", error, { message: "Поздравления с днём рождения" });
  }
}

let timer: NodeJS.Timeout | null = null;

/** Ставит таймер на ближайшее время поздравления; после проверки — снова, на следующий день. */
async function schedule(ctx: BotContext): Promise<void> {
  if (timer) clearTimeout(timer);
  let delay = 60_000; // база недоступна — попробуем через минуту
  try {
    delay = msUntilNext(await birthdayTime(ctx), new Date());
  } catch (error) {
    await ctx.logger.logException("event_error", error, { message: "Поздравления с днём рождения" });
  }
  timer = setTimeout(() => {
    void check(ctx).then(() => schedule(ctx));
  }, delay);
}

/**
 * Проверяет сразу и ставит таймер заново. Вызывается после смены канала или времени в /настройки:
 * старый бот проверял раз в минуту и подхватывал изменения в тот же день, таймер — только назавтра.
 */
export async function rescheduleBirthdays(ctx: BotContext): Promise<void> {
  await check(ctx);
  await schedule(ctx);
}

/**
 * Проверка раз в день в заданное время. При запуске — одна проверка сразу: если бот был выключен
 * в момент поздравления, он поздравит в тот же день (повторов не будет: дата рассылки в настройках).
 */
export const birthdaysModule: Module = {
  name: "birthdays",
  events: [
    on(Events.ClientReady, "on_ready", async (ctx) => {
      await rescheduleBirthdays(ctx);
    }),
  ],
};
