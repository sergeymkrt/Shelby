/** Личные дела: автосоздание, эмбед дела, история (utils/profile.py, utils/factions.py старого бота). */
import {
  ageOn,
  CASE_ACTION_LABELS,
  discordTimestamp,
  formatBirthday,
  FACTIONS,
  fromIso,
  mentionOrSystem,
  mskIsoformat,
  mskToday,
  pyStr,
  Setting,
  USER_STATUS_LABELS,
} from "@shelby/core";
import {
  activeWarningCount,
  addCaseHistory,
  getIdSetting,
  getUser,
  saveUserProfile,
  toId,
  type CaseHistoryRow,
  type UserRow,
} from "@shelby/db";
import { discordErrorText, infoEmbed } from "@shelby/discord";
import { DiscordAPIError, GuildMember, type EmbedBuilder, type Guild, type User } from "discord.js";
import type { BotContext } from "../framework/types";

export const NOT_IN_FAMILY = "Личное дело не найдено: у участника нет семейной роли.";

/**
 * Личное дело участника. Если его нет, но у человека есть семейная роль, дело создаётся автоматически.
 * Возвращает строку users или null, если человек не в семье.
 */
export async function ensureProfile(
  ctx: BotContext,
  guild: Guild,
  user: User | GuildMember,
): Promise<UserRow | null> {
  const row = await getUser(ctx.db, user.id);
  if (row) return row;

  const member = user instanceof GuildMember ? user : (guild.members.cache.get(user.id) ?? null);
  if (!member) return null;

  const familyRoleId = await getIdSetting(ctx.settings, Setting.FAMILY_ROLE);
  if (!(familyRoleId && member.roles.cache.has(familyRoleId))) return null;

  await saveUserProfile(ctx.db, member.id, {
    username: member.user.username,
    globalName: member.user.globalName || member.user.username,
    status: "active",
    joinedAt: member.joinedAt ? mskIsoformat(member.joinedAt) : null,
  });
  await addCaseHistory(ctx.db, {
    userId: member.id,
    action: "profile_created_auto",
    reason: "Дело создано автоматически: участник уже был в семье",
  });
  await ctx.logger.log("cases", "profile_created_auto", {
    user: member,
    target: member,
    message: "Личное дело создано автоматически: участник уже был в семье",
  });
  return getUser(ctx.db, member.id);
}

/** Значение из истории дела: служебные статусы (active, left) — по-русски. */
function caseValue(value: string | null): string {
  if (!value) return "—";
  return USER_STATUS_LABELS[value] ?? value;
}

/** Строка /история-дела: что сделано, кто, когда, было → стало, причина. */
export function caseHistoryLine(item: CaseHistoryRow): string {
  const label = CASE_ACTION_LABELS[item.action] ?? item.action;
  let line = `**${label}** · ${mentionOrSystem(item.authorId)}`;
  if (item.createdAt) line += ` · ${discordTimestamp(item.createdAt, "f")}`;
  if (item.oldValue || item.newValue) line += `\n└ ${caseValue(item.oldValue)} → ${caseValue(item.newValue)}`;
  if (item.reason) line += `\n└ ${Array.from(item.reason).slice(0, 200).join("")}`;
  return line;
}

/**
 * Эмбед личного дела (/дело и панель дел). user — человек в Discord, если известен: без него имя
 * и username берутся из дела.
 */
export async function profileEmbed(
  ctx: BotContext,
  row: UserRow,
  user: User | GuildMember | null = null,
): Promise<EmbedBuilder> {
  const discordId = row.discordId;
  const account = user instanceof GuildMember ? user.user : user;
  const name = account ? account.username : row.username || discordId;
  const warningsCount = await activeWarningCount(ctx.db, discordId);
  // Возраст из даты рождения всегда актуален, сохранённый в деле — только на момент анкеты.
  const birthday = fromIso(row.birthday);
  const age = (birthday ? ageOn(birthday, mskToday()) : null) || row.age;

  const embed = infoEmbed(`Личное дело: ${name}`);
  if (user) embed.setThumbnail(user.displayAvatarURL());
  const fields: [string, string][] = [
    ["Discord ID", `\`${discordId}\` · <@${discordId}>`],
    ["Username", account ? account.username : row.username || "—"],
    ["Global Name", (account ? account.globalName : row.globalName) || "—"],
    ["Статус", pyStr(USER_STATUS_LABELS[row.status ?? ""] ?? row.status)],
    ["Баллы", pyStr(row.points)],
    ["Фракция", row.faction || "—"],
    ["Ник в игре", row.inGameNick || "—"],
    ["Статик", row.static || "—"],
    ["Настоящее имя", row.realName || "—"],
    ["Возраст", String(age || "—")],
    ["Дата рождения", formatBirthday(row.birthday)],
    ["Источник", row.source || "—"],
    ["Дата вступления", discordTimestamp(row.joinedAt)],
    ["Принял", row.acceptedBy ? `<@${row.acceptedBy}>` : "—"],
    ["Верифицировал", row.verifiedBy ? `<@${row.verifiedBy}>` : "—"],
    ["Активные выговоры", String(warningsCount)],
  ];
  if ((row.status === "left" || row.status === "banned") && row.leftAt) {
    fields.splice(4, 0, ["Дата ухода", discordTimestamp(row.leftAt)]);
  }
  for (const [fieldName, value] of fields) embed.addFields({ name: fieldName, value, inline: true });
  return embed;
}

/** Роли фракций из настроек: {"EMS": role_id}. */
export async function getFactionRoles(ctx: BotContext): Promise<Map<string, string>> {
  const value = await ctx.settings.getSetting(Setting.FACTION_ROLES, {});
  const result = new Map<string, string>();
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [name, roleId] of Object.entries(value)) {
    const id = toId(roleId);
    if ((FACTIONS as readonly string[]).includes(name) && id) result.set(name, id);
  }
  return result;
}

/** Выдаёт роль фракции и снимает роли других фракций. Ошибки Discord уходят в лог, не наружу. */
export async function applyFactionRole(ctx: BotContext, member: GuildMember, faction: string): Promise<void> {
  const mapping = await getFactionRoles(ctx);
  const targetId = mapping.get(faction);
  const toRemove = [...mapping.entries()]
    .filter(([name, roleId]) => name !== faction && member.roles.cache.has(roleId))
    .map(([, roleId]) => roleId);
  const target = targetId ? (member.guild.roles.cache.get(targetId) ?? null) : null;
  try {
    if (toRemove.length > 0) await member.roles.remove(toRemove, `Смена фракции на ${faction}`);
    if (target && !member.roles.cache.has(target.id)) {
      await member.roles.add(target, `Фракция ${faction} в анкете`);
      await ctx.logger.log("roles", "faction_role_given", {
        user: member,
        target: member,
        message: `Фракция ${faction}: выдана ${target.toString()}`,
      });
    }
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "faction_role_error", {
      user: member,
      message: `Не удалось выдать роль фракции ${faction}: ${discordErrorText(error)}. Проверь иерархию ролей бота.`,
    });
  }
}
