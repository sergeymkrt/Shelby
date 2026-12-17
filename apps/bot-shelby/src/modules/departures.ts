/**
 * Модуль departures: уход и возвращение участников семьи (cogs/departures.py).
 *
 * Уход (on_member_remove): дело получает статус «Ушёл» и запись в истории, человек убирается из списка
 * исполнителей задач, а руководству в канал уведомлений уходит сводка: сколько был в семье, баллы,
 * выговоры, кто кикнул или забанил (по журналу аудита) и незавершённые задачи. Участником семьи считается
 * тот, у кого дело было активным или была семейная роль.
 *
 * Возвращение (on_member_join): если у зашедшего уже есть дело (ушёл, забанен, отклонён), руководству
 * приходит справка: когда был в семье и когда ушёл, баллы, выговоры за всё время, последние заметки.
 */
import {
  charLength,
  compareIds,
  discordTimestamp,
  parseIso,
  profileNickname,
  pyStr,
  Setting,
  sliceChars,
  USER_STATUS_LABELS,
} from "@shelby/core";
import {
  addCaseHistory,
  getCaseNotes,
  getIdSetting,
  getIdsSetting,
  getUser,
  listWarnings,
  markUserLeft,
  setUserStatus,
  toId,
  unfinishedTasksOf,
  type TaskRow,
  type UserRow,
} from "@shelby/db";
import { baseEmbed, discordErrorText, infoColor, resolveChannel, sortedRoles } from "@shelby/discord";
import {
  AuditLogEvent,
  DiscordAPIError,
  Events,
  type EmbedBuilder,
  type GuildMember,
  type PartialGuildMember,
} from "discord.js";
import { on, type BotContext, type Module } from "../framework/types";
import { findActor } from "../shared/auditLog";
import { setMemberNick } from "../shared/nickname";
import { notifyEmbed } from "../shared/notify";
import { refreshWarningsList } from "../shared/punishments";

const TASK_STATUS: Record<string, string> = { OPEN: "назначена", IN_PROGRESS: "в работе" };

/** Полных дней между датой из базы и end (не меньше 0) или null. */
export function daysBetween(startIso: string | null, end: Date): number | null {
  if (!startIso) return null;
  const start = parseIso(startIso);
  if (start === null) return null;
  return Math.max(Math.floor((end.getTime() - start.getTime()) / 86_400_000), 0);
}

export function pluralDays(n: number): string {
  let word: string;
  if (n % 10 === 1 && n % 100 !== 11) word = "день";
  else if (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) word = "дня";
  else word = "дней";
  return `${n} ${word}`;
}

export function tasksText(
  rows: Pick<TaskRow, "id" | "title" | "priority" | "status" | "channelId">[],
): string {
  const lines = rows.slice(0, 10).map((task) => {
    const title = charLength(task.title) <= 60 ? task.title : `${sliceChars(task.title, 59)}…`;
    const link = task.channelId ? `<#${task.channelId}>` : `#${task.id}`;
    return `P${task.priority} ${link} ${title} — ${TASK_STATUS[task.status] ?? task.status}`;
  });
  if (rows.length > 10) lines.push(`…и ещё ${rows.length - 10}`);
  return lines.join("\n");
}

export function who(row: Pick<UserRow, "inGameNick" | "static">): string {
  const parts = [row.inGameNick, row.static ? `статик ${row.static}` : null];
  return parts.filter(Boolean).join(" · ") || "—";
}

async function alert(
  ctx: BotContext,
  member: GuildMember | PartialGuildMember,
  embed: EmbedBuilder,
  action: string,
  message: string,
): Promise<void> {
  const channelId = await ctx.settings.getSetting(Setting.MANAGEMENT_ALERT_CHANNEL);
  const channel = channelId ? await resolveChannel(ctx.client, toId(channelId)) : null;
  if (channel !== null && "send" in channel) {
    try {
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      await ctx.logger.log("errors", "alert_failed", {
        user: member.user,
        message: `${message}: не отправлено (${discordErrorText(error)})`,
      });
    }
  }
  await ctx.logger.log("members", action, { user: member.user, target: member.user, message });
}

// ---------- Уход ----------

async function onMemberRemove(ctx: BotContext, member: GuildMember | PartialGuildMember): Promise<void> {
  if (member.guild.id !== ctx.config.serverId || member.user.bot) return;
  const row = await getUser(ctx.db, member.id);
  const wasActive = await markUserLeft(ctx.db, member.id);
  const familyRole = await getIdSetting(ctx.settings, Setting.FAMILY_ROLE);
  const hadRole = familyRole !== null && member.roles.cache.has(familyRole);
  if (row === null || !(wasActive || hadRole)) return; // не был в семье: гость, заявитель
  if (!wasActive && !["left", "banned"].includes(row.status ?? "")) {
    await setUserStatus(ctx.db, member.id, "left"); // семейная роль была, а дело не «Активен»
  }

  await addCaseHistory(ctx.db, {
    userId: member.id,
    action: "left_family",
    oldValue: USER_STATUS_LABELS.active,
    newValue: "Ушёл",
  });

  const assignees = await getIdsSetting(ctx.settings, Setting.TASK_ASSIGNEE_USERS);
  const removedFromTasks = assignees.has(member.id);
  if (removedFromTasks) {
    assignees.delete(member.id);
    await ctx.settings.setSetting(
      Setting.TASK_ASSIGNEE_USERS,
      [...assignees].sort(compareIds).map((id) => BigInt(id)),
    );
  }

  // Кик и бан тоже вызывают on_member_remove: кто это сделал, видно в журнале аудита.
  let how = "ушёл сам";
  let moderator = "—";
  for (const [type, verb] of [
    [AuditLogEvent.MemberBanAdd, "забанен"],
    [AuditLogEvent.MemberKick, "кикнут"],
  ] as const) {
    const actor = await findActor(member.guild, type, member.id);
    if (actor !== null) {
      moderator = typeof actor === "string" ? `<@${actor}>` : actor.toString();
      how = `${verb}: ${moderator}`;
      if (type === AuditLogEvent.MemberBanAdd) await setUserStatus(ctx.db, member.id, "banned"); // бан через Discord, а не /бан
      break;
    }
  }

  const days = daysBetween(row.joinedAt, new Date());
  const activeWarnings = await listWarnings(ctx.db, member.id, true);
  const warnings = activeWarnings.length;
  if (warnings > 0) {
    // Выговоры не снимаются: остаются в деле и логах, но из списка активных уходят (дело «Ушёл»).
    const ids = activeWarnings.map((w) => `#${w.id}`).join(", ");
    await addCaseHistory(ctx.db, { userId: member.id, action: "warnings_hidden_departed", newValue: ids });
    await ctx.logger.log("moderation", "warnings_hidden_departed", {
      user: member.user,
      message: `Активные выговоры (${warnings}) убраны из списка: участник покинул семью`,
      metadata: { выговоры: ids },
    });
    const problem = await refreshWarningsList(ctx);
    if (problem) await ctx.logger.log("errors", "warnings_list_error", { message: problem });
  }
  const unfinished = await unfinishedTasksOf(ctx.db, member.id);

  // Шаблон «Уход участника» с панели; выключен — сводку руководству не шлём, в лог пишем.
  const embed = await notifyEmbed(ctx, "leave", {
    user: member.toString(),
    username: member.user.tag,
    id: member.id,
    server: member.guild.name,
    reason: how,
    moderator,
  });
  if (!embed) {
    await ctx.logger.log("members", "family_left", {
      user: member.user,
      target: member.user,
      message: `Покинул семью (${how})`,
    });
    return;
  }
  embed.setThumbnail(member.displayAvatarURL());
  embed.addFields(
    { name: "Ник и статик", value: who(row), inline: true },
    {
      name: "В семье",
      value: `с ${discordTimestamp(row.joinedAt)}` + (days !== null ? `\n${pluralDays(days)}` : ""),
      inline: true,
    },
    { name: "Баллы / выговоры", value: `${row.points} / ${warnings} активных`, inline: true },
  );
  const roles = sortedRoles(member.roles.cache.values())
    .filter((role) => role.id !== member.guild.id)
    .map((role) => role.toString());
  if (roles.length > 0)
    embed.addFields({ name: "Роли", value: sliceChars(roles.join(" "), 1024), inline: false });
  if (unfinished.length > 0) {
    embed.addFields({
      name: "Незавершённые задачи",
      value: sliceChars(tasksText(unfinished), 1024),
      inline: false,
    });
  }
  if (removedFromTasks)
    embed.addFields({ name: "Задачи", value: "Убран из списка исполнителей", inline: false });
  await alert(ctx, member, embed, "family_left", `Покинул семью (${how})`);
}

// ---------- Возвращение ----------

/** «Восстановление ника» (панель, «Общие»): бывшему участнику — ник из личного дела. */
export async function restoreNick(ctx: BotContext, member: GuildMember, row: UserRow): Promise<void> {
  if (!(await ctx.settings.getSetting(Setting.RESTORE_NICK, false))) return;
  const nick = profileNickname(row);
  if (!nick || member.nickname === nick) return;
  try {
    await setMemberNick(ctx.db, member, nick, {
      reason: "Возвращение: ник из личного дела",
      autoRestored: true,
    });
    await ctx.logger.log("nicknames", "auto_restore", {
      user: member,
      target: member,
      message: `Ник из личного дела: ${nick}`,
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "nickname_forbidden", {
      user: member,
      message: `Не удалось вернуть ник «${nick}»: ${discordErrorText(error)}`,
    });
  }
}

async function onMemberJoin(ctx: BotContext, member: GuildMember): Promise<void> {
  if (member.guild.id !== ctx.config.serverId || member.user.bot) return;
  const row = await getUser(ctx.db, member.id);
  if (row === null || ["none", "active"].includes(row.status ?? "")) return;

  await restoreNick(ctx, member, row);
  const allWarnings = await listWarnings(ctx.db, member.id, false);
  const active = allWarnings.filter((w) => w.active).length;
  const notes = await getCaseNotes(ctx.db, member.id, 3);
  const status = (row.status && USER_STATUS_LABELS[row.status]) || pyStr(row.status);

  const embed = baseEmbed(
    "📥 Вернулся бывший участник",
    `${member.toString()} (\`${member.id}\`, ${member.user.tag})\nСтатус в деле: **${status}** · \`/дело\` для подробностей`,
    infoColor(),
  );
  embed.setThumbnail(member.displayAvatarURL());
  embed.addFields({ name: "Ник и статик", value: who(row), inline: true });
  if (row.status !== "rejected") {
    embed.addFields({
      name: "Был в семье",
      value: `${discordTimestamp(row.joinedAt)} — ${discordTimestamp(row.leftAt)}`,
      inline: true,
    });
  }
  embed.addFields(
    { name: "Баллы", value: String(row.points), inline: true },
    { name: "Выговоры", value: `${allWarnings.length} всего, ${active} активных`, inline: true },
  );
  if (notes.length > 0) {
    const lines = notes.map((n) => `• ${sliceChars(n.note, 150)} — <@${n.authorId}>`);
    embed.addFields({ name: "Последние заметки", value: sliceChars(lines.join("\n"), 1024), inline: false });
  }
  await alert(ctx, member, embed, "family_returned", `Вернулся бывший участник (в деле: ${status})`);
}

export const departuresModule: Module = {
  name: "departures",
  events: [
    on(Events.GuildMemberRemove, "on_member_remove", (ctx, member: GuildMember | PartialGuildMember) =>
      onMemberRemove(ctx, member),
    ),
    on(Events.GuildMemberAdd, "on_member_join", (ctx, member: GuildMember) => onMemberJoin(ctx, member)),
  ],
};
