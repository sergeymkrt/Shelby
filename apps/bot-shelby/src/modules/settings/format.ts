/** Подписи значений в /настройки (helpers в cogs/settings.py старого бота). */
import { compareIds, pyStr } from "@shelby/core";
import type { GuildMember, Role } from "discord.js";

export const channelText = (value: unknown) => (value ? `<#${pyStr(value)}>` : "не задан");
export const roleText = (value: unknown) => (value ? `<@&${pyStr(value)}>` : "не задана");
export const rolesText = (ids: Iterable<string>) =>
  [...ids]
    .sort(compareIds)
    .map((i) => `<@&${i}>`)
    .join(", ") || "не заданы";

/** Почему роль нельзя использовать для выдачи ботом, или null. */
export function checkRole(role: Role, me: GuildMember): string | null {
  if (role.id === role.guild.id) return "@everyone выбрать нельзя";
  if (role.managed) return `${role.toString()} управляется интеграцией, бот не может её выдавать`;
  if (role.comparePositionTo(me.roles.highest) >= 0)
    return `${role.toString()} выше роли бота, бот не сможет её выдать`;
  return null;
}
