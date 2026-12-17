/**
 * Заявки в семью: эмбед заявки, приветствие в ЛС, доступ к ветке заявки и Chief рекрутёров
 * (cogs/verification/workflow.py, utils/welcome.py, utils/application_threads.py старого бота).
 *
 * Приватную ветку видит только участник ветки, у которого есть доступ к родительскому каналу. Chief
 * рекрутёров остаётся в открытых ветках заявок, чтобы видеть их и перехватывать. Исключение — заявка,
 * которую взял кто-то из руководства: Chief убирается из ветки и перехватить её не может.
 */
import {
  APP_STATUS_LABELS,
  BOT_NAME,
  DEFAULT_WELCOME_DM,
  formatBirthday,
  pyStr,
  Setting,
  sliceChars,
} from "@shelby/core";
import { CLOSED_STATUSES, listOpenApplicationsWithThreads, toId, type ApplicationRow } from "@shelby/db";
import {
  discordErrorText,
  getChiefRecruiterId,
  infoEmbed,
  isManagement,
  resolveChannel,
  type PermissionEnv,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  PermissionFlagsBits,
  PermissionsBitField,
  ThreadChannel,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type TextChannel,
  type User,
} from "discord.js";
import { notifyEmbed } from "./notify";
import type { BotContext } from "../framework/types";
import { fetchMember } from "./nickname";

export const MAX_STAFF_IN_THREAD = 45;

/** Права заявителя в канале верификации на время заявки: видеть канал и писать только в ветках. */
const APPLICANT_ALLOW = new PermissionsBitField([
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.SendMessagesInThreads,
]);
const APPLICANT_DENY = new PermissionsBitField([PermissionFlagsBits.SendMessages]);
const ACCESS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.SendMessagesInThreads,
];

export const isClosed = (app: Pick<ApplicationRow, "status">) => CLOSED_STATUSES.includes(app.status);

export function buildApplicationEmbed(app: ApplicationRow): EmbedBuilder {
  const embed = infoEmbed(`Заявка в семью ${BOT_NAME}`);
  const fields: [string, string, boolean][] = [
    ["Статус", APP_STATUS_LABELS[app.status] ?? app.status, true],
    ["Discord", `<@${app.discordId}>`, true],
    ["Username", app.username || "—", true],
    ["Возраст", app.age ? String(app.age) : "—", true],
    ["Дата рождения", formatBirthday(app.birthday), true],
    ["Фракция", app.faction || "—", true],
    ["Настоящее имя", app.realName || "—", true],
    ["Статик", app.static || "—", true],
    ["Ник в игре", app.inGameNick || "—", true],
    ["Источник", app.source || "—", false],
  ];
  if (app.claimedBy && !isClosed(app)) fields.push(["В работе", `<@${app.claimedBy}>`, true]);
  else if (app.claimedBy) fields.push(["Вёл заявку", `<@${app.claimedBy}>`, true]);
  if (app.status === "accepted" && app.acceptedBy) fields.push(["Принял", `<@${app.acceptedBy}>`, true]);
  if (app.status === "rejected") {
    if (app.rejectedBy) fields.push(["Отказал", `<@${app.rejectedBy}>`, true]);
    if (app.rejectReason) fields.push(["Причина отказа", sliceChars(app.rejectReason, 1024), false]);
  }
  for (const [name, value, inline] of fields) embed.addFields({ name, value, inline });
  return embed;
}

/** Кнопки под заявкой в её ветке (ThreadActionsView). */
export function threadActions() {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setLabel("Взять в работу").setStyle(ButtonStyle.Secondary).setCustomId("med_claim"),
      new ButtonBuilder().setLabel("Принять").setStyle(ButtonStyle.Success).setCustomId("med_accept"),
      new ButtonBuilder().setLabel("Отклонить").setStyle(ButtonStyle.Danger).setCustomId("med_reject"),
    ),
  ];
}

/** Кнопка «Продолжить анкету» (ContinueApplicationView). */
export function continueApplication() {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Продолжить анкету")
        .setStyle(ButtonStyle.Primary)
        .setCustomId("med_continue_application"),
    ),
  ];
}

/** Панель подачи заявки (VerificationPanelView). */
export function verificationPanel() {
  const embed = infoEmbed(
    `Заявка в семью ${BOT_NAME}`,
    "Нажми кнопку ниже, чтобы пройти верификацию.\n" +
      "После отправки анкеты будет создана приватная ветка для руководства и рекрутов.",
  );
  const button = new ButtonBuilder()
    .setLabel("Пройти верификацию")
    .setStyle(ButtonStyle.Success)
    .setCustomId("med_verify_panel");
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] };
}

// ---------- Приветствие ----------

export async function getWelcomeText(ctx: BotContext): Promise<string> {
  return pyStr((await ctx.settings.getSetting(Setting.WELCOME_DM_TEXT)) || DEFAULT_WELCOME_DM);
}

/** Текст приветствия по шаблону: {user}, {channel}, {server}. */
export function renderWelcome(
  template: string,
  mention: string,
  channelId: string,
  serverName: string,
): string {
  return template
    .replaceAll("{user}", () => mention)
    .replaceAll("{channel}", () => `<#${channelId}>`)
    .replaceAll("{server}", () => serverName);
}

/** Эмбед и кнопка-ссылка приветствия. null, если канал верификации не задан. */
export async function buildWelcomeDm(ctx: BotContext, guild: Guild, member: User | GuildMember) {
  const raw = await ctx.settings.getSetting(Setting.VERIFY_CHANNEL);
  if (!raw) return null;
  const channelId = pyStr(raw);
  const text = renderWelcome(await getWelcomeText(ctx), member.toString(), channelId, guild.name);
  const user = "user" in member ? member.user : member;
  const embed = (await notifyEmbed(
    ctx,
    "welcome",
    { user: member.toString(), username: user.username, server: guild.name, channel: `<#${channelId}>` },
    text,
  ))!;
  const icon = guild.iconURL();
  if (icon) embed.setThumbnail(icon);
  const button = new ButtonBuilder()
    .setLabel("Перейти к верификации")
    .setStyle(ButtonStyle.Link)
    .setURL(`https://discord.com/channels/${guild.id}/${channelId}`);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] };
}

// ---------- Chief рекрутёров ----------

/** Заявку ведёт кто-то из руководства (не сам Chief рекрутёров). */
export async function claimedByManagement(
  guild: Guild,
  env: PermissionEnv,
  app: Pick<ApplicationRow, "claimedBy">,
): Promise<boolean> {
  const claimerId = app.claimedBy;
  if (!claimerId || claimerId === (await getChiefRecruiterId(env.settings))) return false;
  return isManagement(await fetchMember(guild, claimerId), env);
}

/**
 * Выдаёт Chief рекрутёров доступ к каналу ветки (если его нет) и добавляет в ветку.
 * Возвращает текст проблемы или null. Если Chief не задан или это сам заявитель — ничего не делает.
 */
export async function ensureChiefInThread(
  ctx: BotContext,
  thread: ThreadChannel,
  applicantId: string | null = null,
): Promise<string | null> {
  const chiefId = await getChiefRecruiterId(ctx.settings);
  if (!chiefId || chiefId === applicantId) return null;
  const chief = await fetchMember(thread.guild, chiefId);
  if (chief === null) return "Chief рекрутёров не найден на сервере";

  const channel = thread.parent;
  if (channel !== null) {
    const perms = channel.permissionsFor(chief);
    if (!perms?.has(ACCESS)) {
      try {
        await channel.permissionOverwrites.create(
          chief,
          { ViewChannel: true, ReadMessageHistory: true, SendMessagesInThreads: true },
          { reason: "Доступ Chief рекрутёров к веткам заявок" },
        );
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        return `не удалось выдать Chief рекрутёров доступ к ${channel.toString()}: ${discordErrorText(error)}`;
      }
    }
  }

  if (thread.locked) return null; // закрытая заявка: возвращать в неё незачем
  if (thread.archived) {
    // Открытую заявку Discord мог убрать в архив по неактивности: в архивную ветку нельзя добавить.
    try {
      await thread.setArchived(false, "Доступ Chief рекрутёров к заявке");
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      return `не удалось разархивировать ветку: ${discordErrorText(error)}`;
    }
  }
  try {
    await thread.members.add(chief);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `не удалось добавить Chief рекрутёров в ветку: ${discordErrorText(error)}`;
  }
  return null;
}

// ---------- Доступ заявителя ----------

/**
 * Добавляет заявителя в приватную ветку. Возвращает текст проблемы или null. Приватную ветку видит только
 * тот, кто видит родительский канал: если канал закрыт для заявителя, выдаём ему личное разрешение на канал.
 */
export async function giveApplicantAccess(
  channel: TextChannel,
  thread: ThreadChannel,
  member: GuildMember,
): Promise<string | null> {
  if (!channel.permissionsFor(member)?.has(ACCESS)) {
    try {
      await channel.permissionOverwrites.create(
        member,
        { ViewChannel: true, ReadMessageHistory: true, SendMessagesInThreads: true, SendMessages: false },
        { reason: "Доступ заявителя к своей ветке" },
      );
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      if (error.status === 403) {
        return (
          `у заявителя нет доступа к ${channel.toString()}, а бот не может выдать его: ` +
          "нужно право «Управлять правами» (Manage Permissions) в этом канале"
        );
      }
      return `не удалось выдать доступ к ${channel.toString()}: ${discordErrorText(error)}`;
    }
  }
  try {
    await thread.members.add(member);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `не удалось добавить в ветку: ${discordErrorText(error)}`;
  }
  return null;
}

/** Убирает личное разрешение заявителя, если его выдавал бот (ровно APPLICANT_OVERWRITE). */
export async function revokeApplicantAccess(thread: unknown, member: GuildMember | null): Promise<void> {
  const channel = (thread as { parent?: TextChannel | null } | null)?.parent ?? null;
  if (member === null || channel === null || !("permissionOverwrites" in channel)) return;
  const overwrite = channel.permissionOverwrites.cache.get(member.id);
  if (
    !overwrite ||
    overwrite.allow.bitfield !== APPLICANT_ALLOW.bitfield ||
    overwrite.deny.bitfield !== APPLICANT_DENY.bitfield
  ) {
    return;
  }
  try {
    await channel.permissionOverwrites.delete(member, "Заявка закрыта");
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
}

/** ID канала из настройки (int(...) в Python). */
export const settingChannelId = (value: unknown) => (value ? toId(value) : null);

/**
 * Chief рекрутёров сменился: добавить его во все открытые заявки, кроме тех, что ведёт руководство
 * (иначе он увидит только новые). Возвращает, в сколько заявок добавлен.
 */
export async function addChiefToOpenApplications(ctx: BotContext, guild: Guild): Promise<number> {
  let added = 0;
  for (const app of await listOpenApplicationsWithThreads(ctx.db)) {
    const thread = await resolveChannel(ctx.client, app.threadId);
    if (!(thread instanceof ThreadChannel) || (await claimedByManagement(guild, ctx.env, app))) continue;
    if ((await ensureChiefInThread(ctx, thread)) === null) added++;
  }
  return added;
}
