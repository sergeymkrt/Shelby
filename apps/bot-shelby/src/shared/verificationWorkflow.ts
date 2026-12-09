/**
 * Логика заявок: ветка заявки, доступ, взятие в работу, принятие и отклонение
 * (cogs/verification/workflow.py старого бота).
 *
 * Функции принимают interaction уже после defer (эфемерного) и отвечают через editReply.
 */
import {
  APP_STATUS_LABELS,
  BOT_NAME,
  compareIds,
  cooldownMinutes,
  formatMinutes,
  profileNickname,
  Setting,
  sliceChars,
} from "@shelby/core";
import {
  addCaseHistory,
  cancelOpenApplications,
  findBlacklist,
  getApplication,
  getIdSetting,
  getIdsSetting,
  getUser,
  nowIso,
  saveUserProfile,
  setApplicationAccepted,
  setApplicationClaim,
  setApplicationRejected,
  type ApplicationRow,
} from "@shelby/db";
import {
  canModerate,
  discordErrorText,
  errorEmbed,
  getChiefRecruiterId,
  infoEmbed,
  isChiefRecruiter,
  isForbidden,
  sortedRoles,
  successEmbed,
} from "@shelby/discord";
import {
  DiscordAPIError,
  ThreadChannel,
  type Guild,
  type GuildMember,
  type PartialGuildMember,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
  type ChatInputCommandInteraction,
  type Role,
} from "discord.js";
import type { BotContext } from "../framework/types";
import {
  buildApplicationEmbed,
  claimedByManagement,
  ensureChiefInThread,
  isClosed,
  MAX_STAFF_IN_THREAD,
  revokeApplicantAccess,
} from "./applications";
import { fetchMember, setMemberNick } from "./nickname";

type Deferred = MessageComponentInteraction | ModalSubmitInteraction | ChatInputCommandInteraction;

const rolesList = (roles: Role[]) => roles.map((role) => role.toString()).join(", ");

/** Текст ошибки Discord как str(HTTPException) в disnake: «403 Forbidden (error code: 50013): Missing Permissions». */
function httpErrorText(error: unknown): string {
  if (error instanceof DiscordAPIError) {
    return `${error.status} ${httpStatusText(error.status)} (error code: ${error.code}): ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function httpStatusText(status: number): string {
  const texts: Record<number, string> = {
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    429: "Too Many Requests",
    500: "Internal Server Error",
    502: "Bad Gateway",
    503: "Service Unavailable",
  };
  return texts[status] ?? "";
}

/**
 * Участник семьи прямо сейчас. Статуса active в БД мало: человек мог выйти с сервера, пока бот
 * был выключен, и при перезаходе застрять с «уже участник семьи».
 */
export async function isFamilyMember(ctx: BotContext, member: GuildMember | null): Promise<boolean> {
  const familyRoleId = await getIdSetting(ctx.settings, Setting.FAMILY_ROLE);
  if (member === null || !familyRoleId) return member !== null;
  return member.roles.cache.has(familyRoleId);
}

/**
 * Добавляет в ветку Chief рекрутёров и рекрутёров (не больше MAX_STAFF_IN_THREAD). Руководство
 * и владелец автоматически не добавляются: при необходимости заходят в ветку сами.
 */
export async function addStaffToThread(
  ctx: BotContext,
  thread: ThreadChannel,
  applicantId: string,
): Promise<void> {
  const guild = thread.guild;
  const added = new Set<string>();

  const chiefId = await getChiefRecruiterId(ctx.settings);
  if (chiefId && chiefId !== applicantId && (await ensureChiefInThread(ctx, thread, applicantId)) === null) {
    added.add(chiefId);
  }

  for (const roleId of [...(await getIdsSetting(ctx.settings, Setting.RECRUITER_ROLES))]) {
    const role = guild.roles.cache.get(roleId);
    if (!role) continue;
    for (const member of role.members.values()) {
      if (added.size >= MAX_STAFF_IN_THREAD) return;
      if (member.user.bot || member.id === applicantId || added.has(member.id)) continue;
      try {
        await thread.members.add(member);
        added.add(member.id);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
    }
  }
}

/**
 * После взятия заявки в ветке остаются только заявитель, взявший, сам бот и Chief рекрутёров
 * (если передан chiefId). Возвращает ID убранных.
 */
async function removeOthersFromThread(
  thread: ThreadChannel,
  app: ApplicationRow,
  claimer: GuildMember,
  chiefId: string | null,
): Promise<string[]> {
  const keep = new Set([app.discordId, claimer.id, thread.guild.members.me!.id]);
  if (chiefId) keep.add(chiefId);
  let members;
  try {
    members = await thread.members.fetch();
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return [];
  }
  const removed: string[] = [];
  for (const threadMember of members.values()) {
    if (keep.has(threadMember.id)) continue;
    try {
      await thread.members.remove(threadMember.id);
      removed.push(threadMember.id);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }
  return removed;
}

/** Перерисовывает эмбед заявки по данным из БД (статус, кто ведёт, решение). */
async function updateApplicationMessage(
  ctx: BotContext,
  thread: ThreadChannel | null,
  appId: number,
  removeButtons = false,
): Promise<void> {
  const app = await getApplication(ctx.db, appId);
  if (thread === null || app === null || !app.messageId) return;
  try {
    const message = await thread.messages.fetch(app.messageId);
    await message.edit({
      embeds: [buildApplicationEmbed(app)],
      ...(removeButtons ? { components: [] } : {}),
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error; // сообщение удалено или ветка в архиве: статус в БД важнее
  }
}

/**
 * Обновляет статус в сообщении заявки и убирает кнопки, затем блокирует и архивирует ветку,
 * проверяя результат через Discord API. app — строка заявки (уже с новым статусом в БД).
 */
export async function closeApplicationThread(
  ctx: BotContext,
  thread: ThreadChannel | null,
  app: ApplicationRow,
  reason: string,
): Promise<boolean> {
  if (thread === null) return false;
  // Ветку разархивирует отправка/правка, поэтому эмбед правим до блокировки и архивации.
  await updateApplicationMessage(ctx, thread, app.id, true);

  let lastError = "";
  // Две попытки на случай устаревшего объекта ветки или временного сбоя API.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fetch = async () =>
        (await ctx.client.channels.fetch(thread.id, { force: true })) as ThreadChannel;
      let current = await fetch();
      // Архивные ветки неизменяемы, а archived+locked одним запросом Discord иногда выполняет
      // не полностью: сначала блокируем, затем архивируем.
      if (!current.locked) {
        await current.setLocked(true, reason);
        current = await fetch();
      }
      if (!current.archived) {
        await current.setArchived(true, reason);
        current = await fetch();
      }
      if (current.archived && current.locked) return true;
      lastError =
        "Discord API не подтвердил блокировку и архивацию ветки " +
        `(archived=${current.archived ? "True" : "False"}, locked=${current.locked ? "True" : "False"})`;
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      lastError = httpErrorText(error);
    }
  }

  await ctx.logger.log("errors", "thread_close_error", {
    message:
      `Не удалось закрыть ветку заявки (${reason}) после двух попыток: ` +
      `${lastError}. Проверь у бота право «Управлять ветками» (Manage Threads).`,
    metadata: { thread_id: thread.id, причина: reason },
    jumpLink: thread.url,
  });
  return false;
}

// ---------- Решения по заявке ----------

/**
 * Взять заявку в работу или перехватить. thread — ветка заявки, если команда вызвана не из неё
 * (/заявка-перехватить); по умолчанию — канал interaction.
 */
export async function claimApplication(
  ctx: BotContext,
  interaction: Deferred,
  app: ApplicationRow,
  member: GuildMember,
  threadArg: ThreadChannel | null = null,
): Promise<void> {
  const link = threadArg !== null ? `\nВетка: ${threadArg.toString()}` : "";
  const thread = (threadArg ?? interaction.channel) as ThreadChannel;

  if (isClosed(app)) {
    await interaction.editReply({ content: "Заявка уже обработана." });
    return;
  }
  const previous = app.claimedBy && app.claimedBy !== member.id ? app.claimedBy : null;
  const chief = await isChiefRecruiter(member, ctx.env);
  const management = await canModerate(member, ctx.env);
  if (previous && !chief && !management) {
    await interaction.editReply({ content: "Заявку уже взял другой сотрудник." });
    return;
  }
  if (previous && !management && (await claimedByManagement(thread.guild, ctx.env, app))) {
    await interaction.editReply({ content: "Заявку ведёт руководство: перехватить её нельзя." });
    return;
  }

  await setApplicationClaim(ctx.db, app.id, member.id);
  const updated = (await getApplication(ctx.db, app.id))!;
  await updateApplicationMessage(ctx, thread, app.id);

  await ctx.logger.log("verification", previous && chief ? "application_takeover" : "application_claimed", {
    user: updated.discordId,
    actor: member,
    message: previous ? `Заявку перехватил у <@${previous}>` : "Заявка взята в работу",
    metadata: { thread_id: thread.id },
    jumpLink: thread.url ?? "",
  });
  if (previous) {
    try {
      await thread.send({
        embeds: [
          infoEmbed("Заявка перехвачена", `Заявку ведёт ${member.toString()} (раньше вёл <@${previous}>).`),
        ],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }

  const chiefId = await getChiefRecruiterId(ctx.settings);
  // Взял руководство — Chief рекрутёров убирается из ветки вместе с остальными и перехватить не сможет.
  // Иначе Chief остаётся в ветке, чтобы видеть заявку и перехватывать её.
  const keepChief = !(management && member.id !== chiefId);
  const removed = await removeOthersFromThread(thread, updated, member, keepChief ? chiefId : null);
  const chiefProblem = keepChief ? await ensureChiefInThread(ctx, thread, updated.discordId) : null;
  if (removed.length > 0) {
    await ctx.logger.log("threads", "recruiters_removed", {
      user: updated.discordId,
      actor: member,
      message: `Из ветки заявки убрано участников: ${removed.length}`,
      fields: [["Убраны", sliceChars(removed.map((id) => `<@${id}>`).join(" "), 1024)]],
      metadata: { "Chief рекрутёров": chiefId ? `<@${chiefId}>` : "не задан" },
      jumpLink: thread.url ?? "",
    });
  }
  if (chiefProblem) {
    await ctx.logger.log("errors", "chief_readd_failed", {
      user: chiefId,
      message: `Chief рекрутёров не добавлен в ветку заявки: ${chiefProblem}`,
      jumpLink: thread.url ?? "",
    });
  }

  const suffix = removed.length > 0 ? ` Остальные убраны из ветки: ${removed.length}.` : "";
  const text = previous ? `Заявка перехвачена у <@${previous}>.` : "Заявка взята в работу.";
  await interaction.editReply({ content: `${text}${suffix}${link}` });
}

/** Выдаёт роли keep и снимает автороли (их выдают гостям при входе). */
async function updateMemberRoles(ctx: BotContext, target: GuildMember, keep: Role[]): Promise<void> {
  const keepIds = new Set(keep.map((role) => role.id));
  const toAdd = keep.filter((role) => !target.roles.cache.has(role.id));
  // add и remove со списком перезаписывают все роли по кэшу участника, а кэш `target` после add не
  // обновляется: снимаем от участника, которого вернул add, иначе выданные роли пропадут.
  const current = toAdd.length > 0 ? await target.roles.add(toAdd, `Принятие в семью ${BOT_NAME}`) : target;

  const toRemove: Role[] = [];
  for (const roleId of await getIdsSetting(ctx.settings, Setting.AUTOROLES)) {
    const role = target.roles.cache.get(roleId);
    if (role && !keepIds.has(role.id)) toRemove.push(role);
  }
  if (toRemove.length === 0) return;
  try {
    await current.roles.remove(toRemove, `Принятие в семью ${BOT_NAME}: автороли`);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "autoroles_error", {
      user: target,
      message:
        `Не удалось снять роли при принятии (${rolesList(toRemove)}): ${discordErrorText(error)}. ` +
        "Проверь иерархию ролей бота.",
    });
  }
}

/** Доп. роли, из которых рекрутёр выбирает при принятии: только существующие и ниже роли бота. */
export async function extraRoleChoices(ctx: BotContext, guild: Guild): Promise<Role[]> {
  const top = guild.members.me!.roles.highest;
  return [...(await getIdsSetting(ctx.settings, Setting.FAMILY_EXTRA_ROLES))]
    .sort(compareIds)
    .map((id) => guild.roles.cache.get(id))
    .filter((role): role is Role => role !== undefined && !role.managed && role.comparePositionTo(top) < 0);
}

async function announceNewMember(ctx: BotContext, target: GuildMember, nick: string): Promise<void> {
  const channelId = await getIdSetting(ctx.settings, Setting.WELCOME_CHANNEL);
  const channel = channelId ? ctx.client.channels.cache.get(channelId) : undefined;
  if (!channel || !("send" in channel)) return;
  const embed = successEmbed(
    `Новый участник ${BOT_NAME}`,
    `${target.toString()} принят в семью.\nНик: \`${nick}\``,
  );
  try {
    await channel.send({ embeds: [embed] });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
}

/** Принимает заявку: семейная роль, extraRoles (выбранные рекрутёром доп. роли), ник, дело. */
export async function acceptApplication(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  app: ApplicationRow,
  staff: GuildMember,
  extraRoles: Role[] = [],
): Promise<void> {
  const guild = interaction.guild!;
  const thread = interaction.channel as ThreadChannel;

  if (isClosed(app)) {
    await interaction.editReply({ content: "Заявка уже обработана." });
    return;
  }
  const target = await fetchMember(guild, app.discordId);
  if (target === null) {
    await interaction.editReply({ content: "Участник не найден на сервере." });
    return;
  }
  if ((await findBlacklist(ctx.db, { discordId: target.id, static: app.static })).length > 0) {
    await interaction.editReply({
      content: "⛔ Человек в чёрном списке семьи, принять его нельзя. Решение — за руководством.",
    });
    return;
  }

  // Остальные роли (ранги, должности) руководство выдаёт вручную.
  const familyRoleId = await getIdSetting(ctx.settings, Setting.FAMILY_ROLE);
  const familyRole = familyRoleId ? (guild.roles.cache.get(familyRoleId) ?? null) : null;
  if (familyRole === null) {
    await interaction.editReply({ content: "Семейная роль не настроена: `/настройки` → «Семейные роли»." });
    return;
  }

  try {
    await updateMemberRoles(ctx, target, [familyRole, ...extraRoles]);
  } catch (error) {
    if (!isForbidden(error)) throw error;
    await interaction.editReply({ content: "Не удалось выдать роли. Проверь иерархию ролей бота." });
    return;
  }

  let nickResult = "не задан";
  const nick = profileNickname(app);
  if (nick) {
    try {
      await setMemberNick(ctx.db, target, nick, { reason: "Принятие в семью" });
      nickResult = nick;
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      nickResult = isForbidden(error) ? "нет прав на смену ника" : `ошибка: ${discordErrorText(error)}`;
    }
  }

  const existingUser = await getUser(ctx.db, target.id);
  await saveUserProfile(ctx.db, target.id, {
    username: target.user.username,
    globalName: target.user.globalName || target.user.username,
    faction: app.faction,
    realName: app.realName,
    age: app.age,
    birthday: app.birthday,
    static: app.static,
    inGameNick: app.inGameNick,
    source: app.source,
    status: "active",
    acceptedBy: staff.id,
    verifiedBy: app.claimedBy || staff.id,
    joinedAt: nowIso(),
  });
  await addCaseHistory(ctx.db, {
    userId: target.id,
    action: "accepted_to_family",
    oldValue: existingUser ? existingUser.status : null,
    newValue: "active",
    authorId: staff.id,
    reason: "Заявка одобрена",
  });
  await setApplicationAccepted(ctx.db, app.id, staff.id);

  await revokeApplicantAccess(thread, target);
  await closeApplicationThread(ctx, thread, app, "Заявка принята");
  await announceNewMember(ctx, target, nickResult);

  await ctx.logger.log("verification", "application_accepted", {
    user: target,
    actor: staff,
    target,
    message: "Заявка принята",
    metadata: {
      ник: nickResult,
      "доп. роли": extraRoles.length > 0 ? rolesList(extraRoles) : null,
      thread_id: thread.id,
    },
    jumpLink: thread.url ?? "",
  });
  let text = `Участник принят. Ник: \`${nickResult}\``;
  if (extraRoles.length > 0) text += `\nДоп. роли: ${rolesList(extraRoles)}`;
  await interaction.editReply({ content: text, components: [] });
}

/**
 * Оставляет участнику только автороли: снимает остальные роли (кроме тех, что бот снять не может)
 * и выдаёт недостающие автороли. Возвращает итог для ответа и лога.
 */
export async function resetToAutoroles(ctx: BotContext, member: GuildMember): Promise<string> {
  const guild = member.guild;
  const top = guild.members.me!.roles.highest;
  const autoIds = await getIdsSetting(ctx.settings, Setting.AUTOROLES);
  const roles = sortedRoles(member.roles.cache.values()).filter(
    (r) => r.id !== guild.id && !autoIds.has(r.id),
  );
  const below = (role: Role) => role.comparePositionTo(top) < 0;
  const toRemove = roles.filter((r) => !r.managed && below(r));
  const toAdd = [...autoIds]
    .sort(compareIds)
    .map((id) => guild.roles.cache.get(id))
    .filter((role): role is Role => role !== undefined && !member.roles.cache.has(role.id) && below(role));
  const stuck = roles.filter((r) => r.managed || !below(r));
  try {
    // Выдаём от участника, которого вернул remove: кэш `member` после remove не обновляется.
    const current =
      toRemove.length > 0
        ? await member.roles.remove(toRemove, "Заявка отклонена: остаются только автороли")
        : member;
    if (toAdd.length > 0) await current.roles.add(toAdd, "Заявка отклонена: автороли");
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "autoroles_error", {
      user: member,
      message: `Не удалось оставить только автороли при отказе: ${discordErrorText(error)}. Проверь иерархию ролей бота.`,
    });
    return "ошибка смены ролей, см. лог ошибок";
  }
  let result = `снято ${toRemove.length}, выдано авторолей ${toAdd.length}`;
  if (stuck.length > 0) result += `; бот не может снять: ${rolesList(stuck)}`;
  return result;
}

export async function rejectApplication(
  ctx: BotContext,
  interaction: ModalSubmitInteraction,
  app: ApplicationRow,
  staff: GuildMember,
  reason: string,
): Promise<void> {
  const thread = interaction.channel as ThreadChannel;
  const applicantId = app.discordId;

  await setApplicationRejected(ctx.db, app.id, staff.id, reason);

  let targetUser = null;
  try {
    targetUser = await ctx.client.users.fetch(applicantId);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
  if (targetUser) {
    let text = reason;
    const cooldown = cooldownMinutes(await ctx.settings.getSetting(Setting.VERIFY_COOLDOWN, 0));
    if (cooldown) text += `\n\nНовую заявку можно подать через ${formatMinutes(cooldown)}.`;
    try {
      await targetUser.send({ embeds: [errorEmbed(`Заявка в семью ${BOT_NAME} отклонена`, text)] });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }

  // Без кика: человек остаётся на сервере только с авторолями.
  const targetMember = await fetchMember(interaction.guild!, applicantId);
  await revokeApplicantAccess(thread, targetMember);
  const rolesResult = targetMember ? await resetToAutoroles(ctx, targetMember) : "не найден на сервере";

  await closeApplicationThread(ctx, thread, app, "Заявка отклонена");
  await ctx.logger.log("verification", "application_rejected", {
    user: targetUser ?? applicantId,
    actor: staff,
    target: targetUser ?? applicantId,
    message: `Заявка отклонена. Роли: ${rolesResult}`,
    metadata: { причина: reason, thread_id: thread.id },
    jumpLink: thread.url ?? "",
  });
  await interaction.editReply({ content: `Заявка отклонена. Роли: ${rolesResult}` });
}

/** Ушедший участник: закрывает его черновики и открытые заявки вместе с ветками. */
export async function cancelApplicationsOf(
  ctx: BotContext,
  member: GuildMember | PartialGuildMember,
): Promise<void> {
  for (const app of await cancelOpenApplications(ctx.db, member.id)) {
    if (!app.threadId) continue; // черновик без ветки: просто закрыт в БД

    let thread: unknown = member.guild.channels.cache.get(app.threadId) ?? null;
    if (!(thread instanceof ThreadChannel)) {
      try {
        thread = await ctx.client.channels.fetch(app.threadId);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        thread = null;
      }
    }

    if (thread instanceof ThreadChannel) {
      try {
        await thread.send({ embeds: [infoEmbed("Заявка закрыта", "Заявитель покинул сервер.")] });
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
      await closeApplicationThread(ctx, thread, app, "Заявитель покинул сервер");
    }

    await ctx.logger.log("verification", "application_cancelled", {
      user: member.user,
      message: "Заявитель покинул сервер, заявка закрыта",
      metadata: { app_id: app.id, "статус был": APP_STATUS_LABELS[app.status] ?? app.status },
      jumpLink: thread instanceof ThreadChannel ? thread.url : "",
    });
  }
}
