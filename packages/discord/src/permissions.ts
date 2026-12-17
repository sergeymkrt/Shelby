/**
 * Права доступа, как utils/permissions.py старого бота. Зависят от ролей из настроек
 * (руководство, рекрутёры, ведущие ЧС) и OWNER_ID. Право Discord «Администратор» = руководство.
 *
 * «Доступ к командам» (Setting.COMMAND_ACCESS = {"баллы выдать": [role_id]}): если для команды выбраны
 * роли, её используют только эти роли, владелец и «Администратор» — вместо обычной проверки.
 */
import { Setting } from "@shelby/core";
import { getIdSetting, getIdsSetting, toId, type SettingsStore } from "@shelby/db";
import {
  ApplicationCommandOptionType,
  GuildMember,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type BaseInteraction,
  type User,
} from "discord.js";

export interface PermissionEnv {
  settings: Pick<SettingsStore, "getSetting">;
  ownerId: string;
  serverId: string;
}

export type PermissionCheck = (member: GuildMember | null, env: PermissionEnv) => Promise<boolean>;

/**
 * Команды, доступ к которым «Доступ к командам» не меняет: /правила-загрузить — владелец, /настройки и /бэкап — руководство
 * (чтобы руководство не закрыло их само себе).
 */
export const OWNER_ONLY_COMMANDS: ReadonlySet<string> = new Set(["настройки", "бэкап", "правила-загрузить"]);

/** Текст отказа, когда наказание направлено на владельца бота. */
export const OWNER_PROTECTED = "Владелец бота защищён от наказаний.";

/** Проверка прав не пройдена. Текст показывается пользователю (как NoPermission/CheckFailure). */
export class NoPermission extends Error {
  constructor(message = "Недостаточно прав.") {
    super(message);
    this.name = "NoPermission";
  }
}

export function isOwner(
  user: User | GuildMember | string | null | undefined,
  env: Pick<PermissionEnv, "ownerId">,
): boolean {
  const id = typeof user === "string" ? user : user?.id;
  return id === env.ownerId;
}

/** Участник сервера SERVER_ID, который вызвал interaction, или null. */
export async function getGuildMember(
  interaction: BaseInteraction,
  serverId: string,
): Promise<GuildMember | null> {
  if (interaction.member instanceof GuildMember && interaction.member.guild.id === serverId)
    return interaction.member;
  const guild = interaction.guild;
  if (!guild || guild.id !== serverId) return null;
  const cached = guild.members.cache.get(interaction.user.id);
  if (cached) return cached;
  try {
    return await guild.members.fetch(interaction.user.id);
  } catch {
    return null;
  }
}

async function hasRoleFrom(member: GuildMember | null, env: PermissionEnv, key: string): Promise<boolean> {
  if (!member) return false;
  const ids = await getIdsSetting(env.settings, key);
  return member.roles.cache.some((role) => ids.has(role.id));
}

function isAdministrator(member: GuildMember): boolean {
  return member.permissions.has(PermissionFlagsBits.Administrator);
}

/** Руководство: владелец бота, право «Администратор» или роль из настройки «Руководство». */
export const isManagement: PermissionCheck = async (member, env) => {
  if (!member) return false;
  if (isOwner(member, env) || isAdministrator(member)) return true;
  return hasRoleFrom(member, env, Setting.MANAGEMENT_ROLES);
};

export const isRecruiter: PermissionCheck = (member, env) =>
  hasRoleFrom(member, env, Setting.RECRUITER_ROLES);

/** Старший состав (High Staff): роль из настройки «Старший состав». Прав руководства не даёт. */
export const isHighStaff: PermissionCheck = (member, env) =>
  hasRoleFrom(member, env, Setting.HIGH_STAFF_ROLES);

/** Ставить задачи: руководство и старший состав. */
export const canCreateTasks: PermissionCheck = async (member, env) =>
  (await isManagement(member, env)) || (await isHighStaff(member, env));

/** ID Chief рекрутёров из настроек или null. */
export async function getChiefRecruiterId(
  settings: Pick<SettingsStore, "getSetting">,
): Promise<string | null> {
  return getIdSetting(settings, Setting.CHIEF_RECRUITER);
}

export const isChiefRecruiter: PermissionCheck = async (member, env) =>
  member !== null && member.id === (await getChiefRecruiterId(env.settings));

export const canHandleApplications: PermissionCheck = async (member, env) =>
  (await isManagement(member, env)) ||
  (await isRecruiter(member, env)) ||
  (await isChiefRecruiter(member, env));

/** Перехватить любую заявку, даже не будучи в её ветке: Chief рекрутёров и руководство. */
export const canTakeOverApplications: PermissionCheck = async (member, env) =>
  (await isChiefRecruiter(member, env)) || (await isManagement(member, env));

/** Модерировать: руководство и роли модераторов (веб-панель → «Модерирование»). */
export const canModerate: PermissionCheck = async (member, env) =>
  (await isManagement(member, env)) || (await hasRoleFrom(member, env, Setting.MODERATOR_ROLES));

/** Вносить в ЧС, менять и выносить: руководство и роли из настройки «Ведут ЧС». */
export const canBlacklist: PermissionCheck = async (member, env) =>
  (await isManagement(member, env)) || (await hasRoleFrom(member, env, Setting.BLACKLIST_ROLES));

/** Баллы — руководство (роли модераторов баллы не меняют). */
export const canPoints: PermissionCheck = (member, env) => isManagement(member, env);

// ---------------- Доступ к командам по ролям ----------------

/** Полное имя вызванной команды с подкомандами: «баллы выдать». */
export function invokedCommandName(interaction: ChatInputCommandInteraction): string {
  const parts = [interaction.commandName];
  let options = interaction.options.data;
  const groupTypes = [ApplicationCommandOptionType.Subcommand, ApplicationCommandOptionType.SubcommandGroup];
  while (options[0] && groupTypes.includes(options[0].type)) {
    parts.push(options[0].name);
    options = options[0].options ?? [];
  }
  return parts.join(" ");
}

/** {"баллы выдать": Set(role_id)} — только команды, у которых выбраны роли. */
export async function getCommandAccess(
  settings: Pick<SettingsStore, "getSetting">,
): Promise<Map<string, Set<string>>> {
  const value = await settings.getSetting(Setting.COMMAND_ACCESS, {});
  const result = new Map<string, Set<string>>();
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [name, ids] of Object.entries(value as Record<string, unknown>)) {
    const roles = new Set(Array.isArray(ids) ? ids.map(toId).filter((id): id is string => id !== null) : []);
    if (roles.size > 0 && !OWNER_ONLY_COMMANDS.has(name)) result.set(name, roles);
  }
  return result;
}

/** null — для команды роли не выбраны (обычные права). true/false — решение по выбранным ролям. */
export async function commandAccessDecision(
  interaction: ChatInputCommandInteraction,
  env: PermissionEnv,
): Promise<boolean | null> {
  const roles = (await getCommandAccess(env.settings)).get(invokedCommandName(interaction));
  if (!roles) return null;
  const member = await getGuildMember(interaction, env.serverId);
  if (!member) return false;
  if (isOwner(member, env) || isAdministrator(member)) return true;
  return member.roles.cache.some((role) => roles.has(role.id));
}

/** Глобальная проверка всех слэш-команд: не пускает тех, у кого нет ролей из настроек доступа. */
export async function commandAccessCheck(
  interaction: ChatInputCommandInteraction,
  env: PermissionEnv,
): Promise<void> {
  if ((await commandAccessDecision(interaction, env)) === false) {
    throw new NoPermission("Эта команда доступна только ролям, выбранным в настройках доступа.");
  }
}

/** Проверка команды: как декоратор requires(check, message). Роль из «Доступа к командам» пропускает сразу. */
export type CommandCheck = (interaction: ChatInputCommandInteraction, env: PermissionEnv) => Promise<void>;

export function requires(check: PermissionCheck, message = "Недостаточно прав."): CommandCheck {
  return async (interaction, env) => {
    if ((await commandAccessDecision(interaction, env)) === true) return;
    const member = await getGuildMember(interaction, env.serverId);
    if (await check(member, env)) return;
    throw new NoPermission(message);
  };
}

export function ownerOnly(message = "Только владелец бота может это делать."): CommandCheck {
  return async (interaction, env) => {
    if (!isOwner(interaction.user, env)) throw new NoPermission(message);
  };
}
