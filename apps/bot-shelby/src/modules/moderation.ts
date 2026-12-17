/**
 * Модуль moderation: выговоры со сроком и доказательствами, /выговоры, /снять-выговор, мут, кик, бан, разбан,
 * снятие истёкших выговоров по расписанию, защита владельца (cogs/moderation.py старого бота).
 */
import {
  BOT_NAME,
  formatWarnDuration,
  mskIsoSeconds,
  parseDuration,
  parseUserId,
  parseWarnDuration,
  pyStrip,
  sanitizeSingleLine,
  Setting,
  timedeltaStr,
  warningEnds,
  warningLine,
  warningPages,
} from "@shelby/core";
import {
  activeWarningCount,
  addCaseHistory,
  addWarning,
  deactivateWarning,
  expireWarnings,
  getIdSetting,
  getWarning,
  listActiveWarnings,
  listWarnings,
  setUserStatus,
} from "@shelby/db";
import {
  canModerate,
  discordErrorText,
  infoEmbed,
  isForbidden,
  isOwner,
  OWNER_PROTECTED,
  requires,
  warningEmbed,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  Events,
  GuildMember,
  MessageFlags,
  RESTJSONErrorCodes,
  type ChatInputCommandInteraction,
  type MessageComponentInteraction,
  type EmbedBuilder,
  type GuildBan,
  type PartialGuildMember,
  type User,
} from "discord.js";
import { opt, params } from "../framework/commands";
import { send } from "../framework/reply";
import { notifyEmbed } from "../shared/notify";
import { on, type BotContext, type Module } from "../framework/types";
import { attachView } from "../framework/views";
import { findActor } from "../shared/auditLog";
import { chargeWarning, getPunishSettings, refreshWarningsList } from "../shared/punishments";

/** Цель модерации не подходит. Текст уходит пользователю. */
class TargetError extends Error {}

function optionUser(interaction: ChatInputCommandInteraction, required = true): User | null {
  return interaction.options.getUser("участник", required);
}

function checkTarget(ctx: BotContext, interaction: ChatInputCommandInteraction, user: User): void {
  if (user.id === ctx.config.ownerId) throw new TargetError(OWNER_PROTECTED);
  if (user.bot) throw new TargetError("Нельзя применять модерацию к ботам.");
  if (user.id === interaction.user.id) throw new TargetError("Нельзя применять модерацию к себе.");
}

/** Участник сервера для модерации. Без required — null, если человека нет на сервере. */
async function resolveMember(
  ctx: BotContext,
  interaction: ChatInputCommandInteraction,
  user: User,
  options: { checkHierarchy?: boolean; required?: boolean } = {},
): Promise<GuildMember | null> {
  const { checkHierarchy = true, required = true } = options;
  const guild = interaction.guild!;
  let member: GuildMember;
  try {
    member = guild.members.cache.get(user.id) ?? (await guild.members.fetch(user.id));
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    if (required) throw new TargetError("Участник не найден на сервере.");
    return null;
  }
  const author = interaction.member instanceof GuildMember ? interaction.member : null;
  if (
    checkHierarchy &&
    !isOwner(interaction.user, ctx.env) &&
    author &&
    member.roles.highest.comparePositionTo(author.roles.highest) >= 0
  ) {
    throw new TargetError("Нельзя применять это к участнику с равной или высшей ролью.");
  }
  return member;
}

/** Переменные шаблонов ЛС о наказании (панель, «Оповещения»). */
function dmVars(
  interaction: ChatInputCommandInteraction,
  user: User,
  reason: string,
): Record<string, string> {
  return {
    user: user.toString(),
    username: user.username,
    server: interaction.guild?.name ?? BOT_NAME,
    reason,
    moderator: interaction.user.toString(),
  };
}

export async function tryDm(user: User, embed: EmbedBuilder): Promise<boolean> {
  try {
    await user.send({ embeds: [embed] });
    return true;
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return false;
  }
}

async function alertManagement(
  ctx: BotContext,
  user: User,
  activeCount: number,
  threshold: number,
): Promise<void> {
  const channelId = await getIdSetting(ctx.settings, Setting.MANAGEMENT_ALERT_CHANNEL);
  const channel = channelId ? ctx.client.channels.cache.get(channelId) : undefined;
  if (!channel?.isSendable()) return;
  const embed = warningEmbed(
    `Внимание: ${activeCount} активных выговоров`,
    `У участника ${user.toString()} \`${activeCount}\` активных выговоров (порог ${threshold}).\n` +
      "Рекомендуется рассмотреть вопрос о дальнейшем пребывании в семье.",
  );
  try {
    await channel.send({ embeds: [embed] });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "alert_failed", {
      message: `Не удалось написать в ${channel.toString()}: ${discordErrorText(error)}`,
    });
  }
}

/**
 * Выдать выговор: запись, история дела, списание баллов, ЛС по шаблону, лог, уведомление руководству при
 * пороге и обновление списка. Общая часть /выговор и автомодерации (ступень «Выговор»).
 */
export async function issueWarning(
  ctx: BotContext,
  opts: {
    user: User;
    actor: User;
    server: string;
    reason: string;
    ms: number | null;
    evidence: string | null;
  },
) {
  const { user, reason, ms, evidence } = opts;
  const actor = opts.actor;
  const warningId = await addWarning(ctx.db, {
    userId: user.id,
    authorId: actor.id,
    reason,
    expiresAt: ms ? mskIsoSeconds(new Date(Date.now() + ms)) : null,
    evidence,
  });
  const warning = (await getWarning(ctx.db, warningId))!;
  const activeCount = await activeWarningCount(ctx.db, user.id);
  await addCaseHistory(ctx.db, {
    userId: user.id,
    action: "warning_issued",
    newValue: `Выговор #${warningId}` + (ms ? ` на ${formatWarnDuration(ms)}` : ""),
    authorId: actor.id,
    reason,
  });
  const charged = await chargeWarning(ctx, user.id, actor.id, warningId);

  const dm = await notifyEmbed(ctx, "warn", {
    user: user.toString(),
    username: user.username,
    server: opts.server,
    reason,
    moderator: actor.toString(),
    duration: ms ? formatWarnDuration(ms) : "бессрочно",
  });
  if (dm) {
    dm.addFields({ name: "Срок", value: warningEnds(warning), inline: false });
    if (charged) dm.addFields({ name: "Баллы", value: `${charged[0]} → ${charged[1]}`, inline: false });
    await tryDm(user, dm);
  }

  await ctx.logger.log("warnings", "warning_issued", {
    user: user.id,
    actor,
    target: user.id,
    message: `Выговор #${warningId}`,
    metadata: {
      причина: reason,
      срок: ms ? formatWarnDuration(ms) : "бессрочно",
      доказательства: evidence,
      активных: activeCount,
      баллы: charged ? `${charged[0]} → ${charged[1]}` : null,
    },
  });

  const threshold = (await getPunishSettings(ctx)).warn_alert;
  if (threshold && activeCount >= threshold) {
    await alertManagement(ctx, user, activeCount, threshold);
    await ctx.logger.log("warnings", "three_warnings_alert", {
      user: user.id,
      actor,
      target: user.id,
      message: `У участника ${threshold} и более активных выговоров`,
      metadata: { активных: activeCount },
    });
  }
  const problem = await refreshWarningsList(ctx);
  return { warningId, warning, activeCount, charged, problem };
}

async function warn(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const user = optionUser(interaction)!;
  checkTarget(ctx, interaction, user);
  const reason = sanitizeSingleLine(interaction.options.getString("причина", true), 500);
  if (!reason) {
    await send(interaction, { content: "Причина не может быть пустой.", ephemeral: true });
    return;
  }
  const duration = interaction.options.getString("срок");
  let ms: number | null = null;
  if (duration && pyStrip(duration)) {
    ms = parseWarnDuration(duration);
    if (ms === null) {
      await send(interaction, {
        content: "Неверный срок. Примеры: `30 сек`, `10 мин`, `3 ч`, `4 д`, `2 н`, `1д 12ч` (до 365 дней).",
        ephemeral: true,
      });
      return;
    }
  }
  const evidence = sanitizeSingleLine(interaction.options.getString("доказательства") ?? "", 500) || null;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const { warningId, warning, activeCount, charged, problem } = await issueWarning(ctx, {
    user,
    actor: interaction.user,
    server: interaction.guild?.name ?? BOT_NAME,
    reason,
    ms,
    evidence,
  });

  let text = `Выговор выдан. ID: \`${warningId}\`, срок: ${warningEnds(warning)}. Активных выговоров: \`${activeCount}\`.`;
  if (charged) text += `\nБаллы: \`${charged[0]}\` → \`${charged[1]}\`.`;
  if (problem) text += `\n⚠️ Список выговоров: ${problem}.`;
  await interaction.editReply({ content: text });
}

/** Эфемерная панель всех активных выговоров (WarningsPanel): страницы и «Обновить», только для вызвавшего. */
async function warningsPanel(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  let page = 0;
  const build = async () => {
    const rows = await listActiveWarnings(ctx.db);
    const pages = warningPages(rows);
    page = Math.min(page, pages.length - 1);
    const title = "Активные выговоры" + (pages.length > 1 ? ` (${page + 1}/${pages.length})` : "");
    const embed = infoEmbed(title, pages[page]!).setFooter({
      text: `Всего активных: ${rows.length} · снять: /снять-выговор`,
    });
    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("warnings:prev")
        .setLabel("◀")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId("warnings:next")
        .setLabel("▶")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= pages.length - 1),
      new ButtonBuilder().setCustomId("warnings:refresh").setLabel("Обновить").setStyle(ButtonStyle.Primary),
    );
    return { embeds: [embed], components: [buttons] };
  };
  await interaction.reply({ ...(await build()), flags: MessageFlags.Ephemeral });
  const message = await interaction.fetchReply();
  // interaction_check старого бота: чужие нажатия молча игнорируются.
  const own =
    (fn: () => void) =>
    async (i: MessageComponentInteraction): Promise<void> => {
      if (i.user.id !== interaction.user.id) return;
      fn();
      await i.update(await build());
    };
  attachView(ctx, message, {
    owner: "WarningsPanel",
    timeoutSeconds: 600,
    errorReply: "Ошибка в панели выговоров.",
    handlers: {
      "warnings:prev": own(() => (page = Math.max(page - 1, 0))),
      "warnings:next": own(() => (page += 1)),
      "warnings:refresh": own(() => undefined),
    },
  });
}

const expiryLoop = async (ctx: BotContext): Promise<void> => {
  try {
    const expired = await expireWarnings(ctx.db, mskIsoSeconds());
    for (const warning of expired) {
      await addCaseHistory(ctx.db, {
        userId: warning.userId,
        action: "warning_expired",
        oldValue: `Выговор #${warning.id}`,
        reason: warning.reason,
      });
      await ctx.logger.log("warnings", "warning_expired", {
        user: warning.userId,
        target: warning.userId,
        message: `Выговор #${warning.id} снят: истёк срок`,
        metadata: { причина: warning.reason },
      });
    }
    if (expired.length > 0) await refreshWarningsList(ctx);
  } catch (error) {
    await ctx.logger.logException("event_error", error, { message: "Снятие истёкших выговоров" });
  }
};

export const moderationModule: Module = {
  name: "moderation",
  loops: [{ cog: "Moderation", name: "expiry", intervalMs: 60_000, run: expiryLoop }],
  events: [
    // Тайм-аут владельцу, выданный кем-то через Discord, бот сразу снимает.
    on(
      Events.GuildMemberUpdate,
      "on_member_update",
      async (ctx, before: GuildMember | PartialGuildMember, after: GuildMember) => {
        if (
          after.guild.id !== ctx.config.serverId ||
          !isOwner(after, ctx.env) ||
          !after.isCommunicationDisabled()
        ) {
          return;
        }
        if (before.communicationDisabledUntilTimestamp === after.communicationDisabledUntilTimestamp) return;
        const actor = await findActor(after.guild, AuditLogEvent.MemberUpdate, after.id);
        let result: string;
        try {
          await after.timeout(null, OWNER_PROTECTED);
          result = "тайм-аут снят";
        } catch (error) {
          if (!(error instanceof DiscordAPIError)) throw error;
          result = "снять тайм-аут не удалось (роль бота ниже или нет права «Тайм-аут»)";
        }
        await ctx.logger.log("moderation", "owner_protected", {
          user: after,
          actor,
          target: after,
          message: `Тайм-аут владельцу: ${result}`,
        });
      },
    ),
    on(Events.GuildBanAdd, "on_member_ban", async (ctx, ban: GuildBan) => {
      if (ban.guild.id !== ctx.config.serverId || !isOwner(ban.user, ctx.env)) return;
      const actor = await findActor(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
      let result: string;
      try {
        await ban.guild.bans.remove(ban.user, OWNER_PROTECTED);
        result = "бан снят, нужно снова зайти на сервер";
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        result = "снять бан не удалось (нет права «Банить участников»)";
      }
      await ctx.logger.log("moderation", "owner_protected", {
        user: ban.user,
        actor,
        target: ban.user,
        message: `Бан владельца: ${result}`,
      });
    }),
  ],
  commands: [],
};

/** cog_slash_command_error: ожидаемые ошибки модерации отвечаем здесь, остальное — общему обработчику. */
async function onError(
  _ctx: BotContext,
  interaction: ChatInputCommandInteraction,
  error: unknown,
): Promise<boolean> {
  let text: string;
  if (error instanceof TargetError) text = error.message;
  else if (isForbidden(error)) text = "У бота нет прав на это действие. Проверь иерархию ролей.";
  else return false;
  await send(interaction, { content: text, ephemeral: true });
  return true;
}

const moderate = [requires(canModerate)];

moderationModule.commands = [
  {
    name: "выговор",
    description: "Выдать выговор",
    guildOnly: true,
    options: [
      params.user(),
      params.reason(),
      opt.string("срок", "Через сколько снимется: 1 сек, 2 мин, 3 ч, 4 д, 5 н (пусто — бессрочно)"),
      opt.string("доказательства", "Ссылки на скриншоты или видео", { max_length: 500 }),
    ],
    checks: moderate,
    onError,
    run: warn,
  },
  {
    name: "выговоры",
    description: "Активные выговоры: участника или всех",
    options: [params.user("Чьи выговоры (пусто — все активные)", { required: false })],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const user = optionUser(interaction, false);
      if (!user) {
        await warningsPanel(ctx, interaction);
        return;
      }
      const rows = await listWarnings(ctx.db, user.id, true);
      if (rows.length === 0) {
        await send(interaction, { content: "Активных выговоров нет.", ephemeral: true });
        return;
      }
      const text = Array.from(rows.map(warningLine).join("\n\n")).slice(0, 4000).join("");
      await send(interaction, {
        embeds: [infoEmbed(`Активные выговоры: ${user.username}`, text)],
        ephemeral: true,
      });
    },
  },
  {
    name: "снять-выговор",
    description: "Снять выговор по ID",
    options: [
      opt.integer("id", "Номер выговора из /выговоры", { required: true, min_value: 1 }),
      params.reason(undefined, { required: false }),
    ],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const warningId = interaction.options.getInteger("id", true);
      const warning = await getWarning(ctx.db, warningId);
      if (!warning) {
        await send(interaction, { content: "Выговор не найден.", ephemeral: true });
        return;
      }
      const reason =
        sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || "Причина не указана";
      if (!(await deactivateWarning(ctx.db, warningId, interaction.user.id, reason))) {
        await send(interaction, { content: "Выговор уже снят.", ephemeral: true });
        return;
      }
      await addCaseHistory(ctx.db, {
        userId: warning.userId,
        action: "warning_removed",
        oldValue: `Выговор #${warningId}`,
        authorId: interaction.user.id,
        reason,
      });
      await ctx.logger.log("warnings", "warning_removed", {
        user: warning.userId,
        actor: interaction.user,
        target: warning.userId,
        message: `Выговор #${warningId} снят`,
        metadata: { причина: reason },
      });
      await refreshWarningsList(ctx);
      await send(interaction, { content: `Выговор \`${warningId}\` снят.`, ephemeral: true });
    },
  },
  {
    name: "мут",
    description: "Выдать мут (таймаут)",
    guildOnly: true,
    options: [
      params.user(),
      opt.string("длительность", "Например: 10m, 1h, 1d, 10мин, 1час (до 28 дней)", { required: true }),
      params.reason(undefined, { required: false }),
    ],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const user = optionUser(interaction)!;
      checkTarget(ctx, interaction, user);
      const ms = parseDuration(interaction.options.getString("длительность", true));
      if (!ms) {
        await send(interaction, {
          content: "Неверная длительность. Примеры: `10m`, `1h`, `1d`, `7d`, `10мин`, `1час`, `1день`.",
          ephemeral: true,
        });
        return;
      }
      const target = (await resolveMember(ctx, interaction, user))!;
      const reason =
        sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || `Модерация ${BOT_NAME}`;
      await target.timeout(ms, reason);
      const dm = await notifyEmbed(ctx, "mute", {
        ...dmVars(interaction, user, reason),
        duration: timedeltaStr(ms),
      });
      if (dm) await tryDm(user, dm);
      await ctx.logger.log("moderation", "timeout_added", {
        user: target,
        actor: interaction.user,
        target,
        message: `Таймаут на ${timedeltaStr(ms)}`,
        metadata: { длительность: timedeltaStr(ms), причина: reason },
      });
      await send(interaction, {
        content: `Участник ${target.toString()} получил таймаут на \`${timedeltaStr(ms)}\`.`,
        ephemeral: true,
      });
    },
  },
  {
    name: "размут",
    description: "Снять таймаут",
    guildOnly: true,
    options: [params.user(), params.reason(undefined, { required: false })],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const target = (await resolveMember(ctx, interaction, optionUser(interaction)!, {
        checkHierarchy: false,
      }))!;
      const reason =
        sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || "Снятие таймаута";
      await target.timeout(null, reason);
      await ctx.logger.log("moderation", "timeout_removed", {
        user: target,
        actor: interaction.user,
        target,
        message: "Таймаут снят",
        metadata: { причина: reason },
      });
      await send(interaction, { content: `Таймаут снят с ${target.toString()}.`, ephemeral: true });
    },
  },
  {
    name: "кик",
    description: "Кикнуть участника",
    guildOnly: true,
    options: [params.user(), params.reason()],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const user = optionUser(interaction)!;
      checkTarget(ctx, interaction, user);
      const target = (await resolveMember(ctx, interaction, user))!;
      const reason =
        sanitizeSingleLine(interaction.options.getString("причина", true), 500) || `Кик ${BOT_NAME}`;
      // ЛС до кика: после него общего сервера может не остаться.
      const dm = await notifyEmbed(ctx, "kick", dmVars(interaction, user, reason));
      if (dm) await tryDm(user, dm);
      await target.kick(reason);
      await setUserStatus(ctx.db, target.id, "left");
      await ctx.logger.log("moderation", "member_kicked", {
        user: target,
        actor: interaction.user,
        target,
        message: "Участник кикнут",
        metadata: { причина: reason },
      });
      await send(interaction, { content: `${target.toString()} кикнут.`, ephemeral: true });
    },
  },
  {
    name: "бан",
    description: "Забанить участника",
    guildOnly: true,
    options: [
      params.user(),
      params.reason(),
      opt.integer("удалить-дней", "Удалить сообщения за N дней (0–7)", { min_value: 0, max_value: 7 }),
    ],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const user = optionUser(interaction)!;
      checkTarget(ctx, interaction, user);
      const reason =
        sanitizeSingleLine(interaction.options.getString("причина", true), 500) || `Бан ${BOT_NAME}`;
      const deleteDays = interaction.options.getInteger("удалить-дней") ?? 0;
      // Команда может выполняться дольше 3 секунд (ЛС, бан, база, логирование).
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      await resolveMember(ctx, interaction, user, { required: false }); // проверка иерархии, если человек на сервере
      const dm = await notifyEmbed(ctx, "ban", dmVars(interaction, user, reason));
      if (dm) await tryDm(user, dm);
      await interaction.guild!.bans.create(user, { deleteMessageSeconds: deleteDays * 86400, reason });
      await setUserStatus(ctx.db, user.id, "banned");
      await ctx.logger.log("moderation", "member_banned", {
        user: user.id,
        actor: interaction.user,
        target: user.id,
        message: "Участник забанен",
        metadata: { причина: reason, "удалено дней": deleteDays },
      });
      await interaction.editReply({ content: `${user.toString()} забанен.` });
    },
  },
  {
    name: "разбан",
    description: "Разбанить по ID",
    guildOnly: true,
    options: [
      opt.string("id", "ID пользователя или упоминание", { required: true }),
      params.reason(undefined, { required: false }),
    ],
    checks: moderate,
    onError,
    run: async (ctx, interaction) => {
      const uid = parseUserId(interaction.options.getString("id", true));
      if (uid === null) {
        await send(interaction, {
          content: "ID должен быть числом. Пример: `1104351734144454768`.",
          ephemeral: true,
        });
        return;
      }
      let user: User;
      try {
        user = await ctx.client.users.fetch(uid);
      } catch (error) {
        if (!(error instanceof DiscordAPIError && error.status === 404)) throw error;
        await send(interaction, { content: "Пользователь с таким ID не найден в Discord.", ephemeral: true });
        return;
      }
      const reason =
        sanitizeSingleLine(interaction.options.getString("причина") ?? "", 500) || `Разбан ${BOT_NAME}`;
      try {
        await interaction.guild!.bans.remove(user, reason);
      } catch (error) {
        if (!(
          error instanceof DiscordAPIError &&
          (error.status === 404 || error.code === RESTJSONErrorCodes.UnknownBan)
        )) {
          throw error;
        }
        await send(interaction, {
          content: "Пользователь не найден в бан-листе этого сервера.",
          ephemeral: true,
        });
        return;
      }
      await ctx.logger.log("moderation", "member_unbanned", {
        user: uid,
        actor: interaction.user,
        target: uid,
        message: "Участник разбанен",
        metadata: { причина: reason },
      });
      await send(interaction, {
        content: `Пользователь \`${uid}\` (${user.toString()}) разбанен.`,
        ephemeral: true,
      });
    },
  },
];
