/**
 * Панель «Состав семьи»: актуальный список участников по рангам, которые выдаются ролями Discord
 * (utils/roster.py старого бота).
 *
 * Роль каждого ранга и канал списка задаются в /настройки → «Состав». Человек стоит в самом высоком своём
 * ранге. Chief Recruits — не роль, а человек из /настройки → «Руководство и рекрутёры»: он подписан
 * «(Chief Recruits)» в своём ранге и ещё раз выводится в начале раздела Recruits под подписью
 * «Chief рекрутёров», остальные рекрутёры — под «Основной состав».
 *
 * Список может не влезть в одно сообщение: тексты режутся на страницы по MAX_PAGE_CHARS, каждая
 * страница — отдельное сообщение.
 */
import { BOT_NAME, casefold, charLength, COLORS, compareIds, comparePy, pyStr, Setting } from "@shelby/core";
import { toId, type SettingsStore } from "@shelby/db";
import { baseEmbed, discordErrorText, getChiefRecruiterId } from "@shelby/discord";
import { DiscordAPIError, type Guild, type Message } from "discord.js";
import type { BotContext } from "../framework/types";

/** Ранги сверху вниз: ключ в настройке, название, эмодзи. */
export const RANKS: [string, string, string][] = [
  ["leader", "Leader", "👑"],
  ["first_lady", "First Lady", "💎"],
  ["dep_leaders", "Dep Leaders", "⭐"],
  ["assistant_leaders", "Assistant Leaders", "🛡️"],
  ["recruits", "Recruits", "📋"],
  ["trusted", "Trusted Members", "🤝"],
  ["mains", "Mains", "🔹"],
  ["fresh", "Fresh Faces", "🌱"],
];
const CHIEF_LABEL = "Chief Recruits";
const RECRUITS_KEY = "recruits";
const CHIEF_CAPTION = "__*Chief рекрутёров*__";
const MAIN_CAPTION = "__*Основной состав*__";
export const ROLE_LABELS: Record<string, string> = Object.fromEntries(
  RANKS.map(([key, title]) => [key, title]),
);

const MAX_PAGE_CHARS = 3900; // запас до 4096 на заголовок «(продолжение)»
const EMPTY = "—";

/** {"leader": role_id, ...} — только заданные роли. */
export async function getRosterRoles(
  settings: Pick<SettingsStore, "getSetting">,
): Promise<Map<string, string>> {
  const value = (await settings.getSetting(Setting.ROSTER)) || {};
  const result = new Map<string, string>();
  if (typeof value !== "object" || Array.isArray(value)) return result;
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (key in ROLE_LABELS && /^\d+$/.test(pyStr(v))) result.set(key, BigInt(pyStr(v)).toString());
  }
  return result;
}

export type RosterMember = [id: string, name: string, roleIds: Set<string>];
type Person = [name: string, id: string];
const byPerson = (a: Person, b: Person) => comparePy(a[0], b[0]) || compareIds(a[1], b[1]);

/**
 * Разделы списка: [заголовок, строки]. Разделы без роли в настройках не выводятся, пустые выводятся
 * с «—». Внутри раздела — по алфавиту.
 */
export function rosterSections(
  members: RosterMember[],
  mapping: Map<string, string>,
  chiefId: string | null = null,
): [string, string[]][] {
  const byRank = new Map<string, Person[]>(RANKS.map(([key]) => [key, []]));
  const chiefs: Person[] = [];
  for (const [memberId, name, roleIds] of members) {
    const isChief = memberId === chiefId;
    if (isChief) chiefs.push([casefold(name), memberId]);
    const rank = RANKS.find(([key]) => mapping.get(key) && roleIds.has(mapping.get(key)!))?.[0];
    // Chief, у которого высший ранг Recruits, уже стоит в блоке Chief Recruits этого раздела.
    if (rank && !(isChief && rank === RECRUITS_KEY)) byRank.get(rank)!.push([casefold(name), memberId]);
  }

  const chiefIds = new Set(chiefs.map(([, id]) => id));
  const sections: [string, string[]][] = [];
  for (const [key, title, emoji] of RANKS) {
    if (!mapping.get(key)) continue;
    const people = [...byRank.get(key)!].sort(byPerson);
    let lines = people.map(([, id]) => `<@${id}>` + (chiefIds.has(id) ? ` (${CHIEF_LABEL})` : ""));
    let count = people.length;
    if (key === RECRUITS_KEY && chiefs.length > 0) {
      const chiefLines = [...chiefs].sort(byPerson).map(([, id]) => `<@${id}> (${CHIEF_LABEL})`);
      lines = [CHIEF_CAPTION, ...chiefLines, ...(lines.length > 0 ? ["", MAIN_CAPTION, ...lines] : [])];
      count += chiefs.length;
    }
    sections.push([`${emoji} **${title}** · ${count}`, lines.length > 0 ? lines : [EMPTY]]);
  }
  return sections;
}

/**
 * Тексты сообщений, каждый не длиннее limit. Раздел, который не влез, продолжается на следующей
 * странице с пометкой «(продолжение)»; заголовок раздела не остаётся в конце страницы без строк.
 */
export function rosterPages(sections: [string, string[]][], limit = MAX_PAGE_CHARS): string[] {
  const pages: string[] = [];
  let current = "";
  for (const [header, lines] of sections) {
    if (current && charLength(current) + 2 + charLength(header) + 1 + charLength(lines[0]!) > limit) {
      pages.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${header}` : header;
    for (const line of lines) {
      if (charLength(current) + 1 + charLength(line) > limit) {
        pages.push(current);
        current = `${header} (продолжение)`;
      }
      current += "\n" + line;
    }
  }
  pages.push(current || "Роли рангов не настроены.");
  return pages;
}

/** Участники сервера для rosterSections: без ботов, имя — ник на сервере. */
function guildMembers(guild: Guild): RosterMember[] {
  return [...guild.members.cache.values()]
    .filter((m) => !m.user.bot)
    .map((m) => [m.id, m.displayName, new Set(m.roles.cache.keys())]);
}

const isNotFound = (error: unknown) => error instanceof DiscordAPIError && error.status === 404;

/** Обновляет список состава в канале (если он задан). Возвращает текст проблемы или null. */
export async function refreshRoster(ctx: BotContext): Promise<string | null> {
  const channelId = await ctx.settings.getSetting(Setting.ROSTER_CHANNEL);
  const id = channelId ? toId(channelId) : null;
  if (channelId && id === null)
    throw new Error(`invalid literal for int() with base 10: ${pyStr(channelId)}`);
  const channel = id ? ctx.client.channels.cache.get(id) : undefined;
  if (!channel || !("messages" in channel) || !("guild" in channel)) {
    return channelId ? "канал состава недоступен" : null;
  }
  const guild = ctx.client.guilds.cache.get(ctx.config.serverId) ?? channel.guild;

  const mapping = await getRosterRoles(ctx.settings);
  const members = guildMembers(guild);
  const pages = rosterPages(rosterSections(members, mapping, await getChiefRecruiterId(ctx.settings)));
  const rankRoles = new Set(mapping.values());
  const total = members.filter(([, , roles]) => [...roles].some((r) => rankRoles.has(r))).length;

  const saved = (await ctx.settings.getSetting(Setting.ROSTER_MESSAGES)) || [];
  let oldIds = (Array.isArray(saved) ? saved : [...String(saved)])
    .map(pyStr)
    .filter((v) => /^\d+$/.test(v))
    .map((v) => BigInt(v).toString());

  const deleteQuietly = async (messageId: string) => {
    try {
      await channel.messages.delete(messageId);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  };
  // Страниц стало больше: новые сообщения встали бы после чужих, поэтому список публикуется заново.
  if (pages.length > oldIds.length) {
    for (const messageId of oldIds) await deleteQuietly(messageId);
    oldIds = [];
  }

  const newIds: string[] = [];
  try {
    for (const [index, text] of pages.entries()) {
      const title =
        `👥 Состав семьи ${BOT_NAME}` + (pages.length > 1 ? ` (${index + 1}/${pages.length})` : "");
      const embed = baseEmbed(title, text, COLORS.info).setFooter({
        text: `В составе: ${total} · обновлено`,
      });
      let message: Message | null = null;
      if (index < oldIds.length) {
        try {
          message = await channel.messages.fetch(oldIds[index]!);
          await message.edit({ content: null, embeds: [embed], allowedMentions: { parse: [] } });
        } catch (error) {
          if (!isNotFound(error)) throw error;
          message = null;
        }
      }
      message ??= await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
      newIds.push(message.id);
    }
    for (const messageId of oldIds.slice(pages.length)) await deleteQuietly(messageId);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `не удалось обновить состав в ${channel.toString()}: ${discordErrorText(error)}`;
  } finally {
    if (newIds.length > 0) {
      await ctx.settings.setSetting(
        Setting.ROSTER_MESSAGES,
        newIds.map((v) => BigInt(v)),
      );
    }
  }
  return null;
}
