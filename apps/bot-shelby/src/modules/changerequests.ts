/**
 * Модуль changerequests: заявки на смену ника и фракции (cogs/changerequests.py).
 *
 * Панель с кнопками «Сменить ник» / «Сменить фракцию» → форма (для фракции сначала выбор из списка) →
 * заявка в канале руководства с кнопками «Одобрить» / «Отказать». После одобрения бот обновляет личное
 * дело и ник на сервере («Ник в игре | Имя») или роль фракции. Результат приходит заявителю в ЛС.
 *
 * Подать заявку может участник семьи (активное дело или семейная роль), одну заявку каждого вида за раз.
 * Решает руководство (can_moderate). Кнопки обрабатываются слушателями по префиксу custom_id `change:`.
 */
import {
  BOT_NAME,
  compareIds,
  FACTION_CHOICES,
  generateNickname,
  NO_FACTION,
  normalizeFaction,
  parseDigits,
  pyStrip,
  sanitizeSingleLine,
  Setting,
} from "@shelby/core";
import {
  addCaseHistory,
  addChangeRequest,
  cancelChangeRequest,
  getChangeRequest,
  getIdsSetting,
  getUser,
  pendingChangeRequest,
  reviewChangeRequest,
  saveUserProfile,
  setChangeRequestMessage,
  toId,
  type ChangeRequestRow,
  type UserRow,
} from "@shelby/db";
import {
  baseEmbed,
  canModerate,
  discordErrorText,
  editMessage,
  fetchMessage,
  getGuildMember,
  resolveChannel,
  sendTo,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  DiscordAPIError,
  MessageFlags,
  StringSelectMenuBuilder,
  type Guild,
  type Message,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
  type Role,
  type User,
} from "discord.js";
import { buildModal, type TextField } from "../framework/modals";
import { send, type RepliableInteraction } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";
import { setMemberNick } from "../shared/nickname";
import { applyFactionRole, ensureProfile } from "../shared/profile";
import {
  FACTION_ID,
  KINDS,
  NICK_ID,
  PREFIX,
  requestComponents,
  requestEmbed,
  STATUS,
} from "../shared/changerequests";

const NICK_MAX = 32;
const REASON_MAX = 300;
const NOT_STAFF = "Решать заявки может только руководство.";

/** Эфемерный ответ или followup, если ответ уже был (reply в cogs/changerequests.py). */
const reply = (interaction: RepliableInteraction, text: string) =>
  send(interaction, { content: text, ephemeral: true });

function reasonInput(required = false): TextField {
  return {
    customId: "reason",
    label: required ? "Причина" : "Причина (необязательно)",
    paragraph: true,
    maxLength: REASON_MAX,
    required,
    ...(required ? { placeholder: "Почему меняешь фракцию" } : {}),
  };
}

function textValue(interaction: ModalSubmitInteraction, id: string): string {
  try {
    return interaction.fields.getTextInputValue(id) ?? "";
  } catch {
    return "";
  }
}

async function guard(ctx: BotContext, interaction: RepliableInteraction, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const customId = "customId" in interaction ? interaction.customId : "";
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Заявки на смену: ${customId}`,
    });
    try {
      await reply(interaction, "Ошибка при обработке. Подробности в логе ошибок.");
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

// ---------- подача ----------

/** Дело заявителя или null (тогда ответ уже отправлен). */
async function eligible(
  ctx: BotContext,
  interaction: RepliableInteraction,
  kind: string,
): Promise<UserRow | null> {
  if (!(await ctx.settings.getSetting(Setting.CHANGE_REQUESTS_CHANNEL))) {
    await reply(interaction, "Канал заявок ещё не настроен. Напиши руководству.");
    return null;
  }
  const row = interaction.guild ? await ensureProfile(ctx, interaction.guild, interaction.user) : null;
  if (row === null || row.status !== "active") {
    await reply(interaction, "Подать заявку может только участник семьи.");
    return null;
  }
  const pending = await pendingChangeRequest(ctx.db, interaction.user.id, kind);
  if (pending !== null) {
    let link = "";
    if (pending.channelId && pending.messageId) {
      const guildId = interaction.guildId ?? "@me";
      link = ` (https://discord.com/channels/${guildId}/${pending.channelId}/${pending.messageId})`;
    }
    await reply(
      interaction,
      `У тебя уже есть заявка на смену ${KINDS[kind]![2]} #${pending.id}${link}, дождись решения.`,
    );
    return null;
  }
  return row;
}

async function openNickForm(ctx: BotContext, interaction: MessageComponentInteraction) {
  const row = await eligible(ctx, interaction, "nick");
  if (row === null) return;
  await interaction.showModal(
    buildModal(`${PREFIX}nick-form`, "Смена ника", [
      {
        customId: "nick",
        label: "Новый ник в игре",
        maxLength: NICK_MAX,
        placeholder: row.inGameNick || "Имя Фамилия",
      },
      reasonInput(),
    ]),
  );
}

async function openFactionPick(ctx: BotContext, interaction: MessageComponentInteraction) {
  const row = await eligible(ctx, interaction, "faction");
  if (row === null) return;
  const current = normalizeFaction(row.faction);
  const options = FACTION_CHOICES.filter((f) => f !== current).map((f) => ({
    label: f,
    value: f,
    ...(f === NO_FACTION
      ? { emoji: { name: "🚫" }, description: "Ушёл из фракции, роль фракции снимется" }
      : {}),
  }));
  const select = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}faction-pick`)
    .setPlaceholder("Новая фракция")
    .addOptions(options);
  await interaction.reply({
    content: `Сейчас в деле: **${current || "—"}**. Выбери новую фракцию:`,
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)],
    flags: MessageFlags.Ephemeral,
  });
}

async function openFactionForm(interaction: MessageComponentInteraction) {
  const values = (interaction as unknown as { values?: string[] }).values ?? [];
  const faction = normalizeFaction(values[0] ?? "");
  if (faction === null) {
    await reply(interaction, "Такой фракции нет.");
    return;
  }
  await interaction.showModal(
    buildModal(`${PREFIX}faction-form:${faction}`, `Смена фракции на ${faction}`, [reasonInput(true)]),
  );
}

async function submit(ctx: BotContext, interaction: ModalSubmitInteraction, kind: string, rawValue: string) {
  const newValue = kind === "nick" ? sanitizeSingleLine(rawValue, NICK_MAX) : normalizeFaction(rawValue);
  if (!newValue) return reply(interaction, "Новое значение не может быть пустым.");
  const row = await eligible(ctx, interaction, kind);
  if (row === null) return;
  const oldValue = kind === "nick" ? row.inGameNick : row.faction;
  if (pyStrip(oldValue ?? "").toLowerCase() === newValue.toLowerCase()) {
    return reply(interaction, "Это и так твоё текущее значение в деле.");
  }
  const channel = await resolveChannel(
    ctx.client,
    toId(await ctx.settings.getSetting(Setting.CHANGE_REQUESTS_CHANNEL)),
  );
  if (channel === null) return reply(interaction, "Канал заявок недоступен. Напиши руководству.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const reason = sanitizeSingleLine(textValue(interaction, "reason"), REASON_MAX) || null;
  if (kind === "faction" && !reason) {
    await interaction.editReply({ content: "Укажи причину смены фракции." });
    return;
  }
  const requestId = await addChangeRequest(ctx.db, {
    userId: interaction.user.id,
    kind,
    oldValue,
    newValue,
    reason,
  });
  const request = (await getChangeRequest(ctx.db, requestId))!;
  const guild = interaction.guild;
  const staffRoles = [...(await getIdsSetting(ctx.settings, Setting.MANAGEMENT_ROLES))]
    .sort(compareIds)
    .map((id) => guild?.roles.cache.get(id))
    .filter((role): role is Role => role !== undefined);
  const displayName =
    (interaction.member && "displayName" in interaction.member ? interaction.member.displayName : null) ??
    interaction.user.displayName;
  let message: Message;
  try {
    const content = staffRoles.map((role) => role.toString()).join(" ");
    message = await sendTo(channel as Parameters<typeof sendTo>[0], `${KINDS[kind]![1]}: ${displayName}`, {
      ...(content ? { content } : {}),
      embeds: [requestEmbed(request, row.realName)],
      components: requestComponents(request),
      allowedMentions: { roles: staffRoles.map((role) => role.id) },
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await cancelChangeRequest(ctx.db, requestId);
    await interaction.editReply({ content: `Не удалось отправить заявку: ${discordErrorText(error)}` });
    return;
  }
  await setChangeRequestMessage(ctx.db, requestId, message.channelId, message.id);
  await ctx.logger.log("cases", "change_request_created", {
    user: interaction.user,
    target: interaction.user,
    message: `#${requestId} ${KINDS[kind]![1].toLowerCase()}: \`${oldValue || "—"}\` → \`${newValue}\``,
    jumpLink: message.url,
  });
  await interaction.editReply({
    content: `✅ Заявка #${requestId} отправлена руководству. Результат придёт в личные сообщения.`,
  });
}

// ---------- решение ----------

async function staff(ctx: BotContext, interaction: RepliableInteraction): Promise<boolean> {
  if (await canModerate(await getGuildMember(interaction, ctx.config.serverId), ctx.env)) return true;
  await reply(interaction, NOT_STAFF);
  return false;
}

async function render(ctx: BotContext, requestId: number, message: Message | null = null): Promise<void> {
  const request = await getChangeRequest(ctx.db, requestId);
  if (request === null) return;
  const profile = await getUser(ctx.db, request.userId);
  const target = message ?? (await fetchMessage(ctx.client, request.channelId, request.messageId));
  if (target !== null) {
    await editMessage(target, {
      embeds: [requestEmbed(request, profile ? profile.realName : null)],
      components: requestComponents(request),
    });
  }
}

/** Вносит изменение в дело и на сервер. Возвращает строку для ответа руководству. */
async function apply(
  ctx: BotContext,
  guild: Guild | null,
  request: ChangeRequestRow,
  actor: User,
): Promise<string> {
  const { userId, kind, newValue } = request;
  await saveUserProfile(ctx.db, userId, kind === "nick" ? { inGameNick: newValue } : { faction: newValue });
  await addCaseHistory(ctx.db, {
    userId,
    action: kind === "nick" ? "nick_changed" : "faction_changed",
    oldValue: request.oldValue,
    newValue,
    authorId: actor.id,
    reason: `Заявка #${request.id}`,
  });
  const member = guild?.members.cache.get(userId) ?? null;
  if (member === null) return "Дело обновлено, но участника нет на сервере.";
  if (kind === "faction") {
    await applyFactionRole(ctx, member, newValue);
    return `Фракция в деле: ${newValue}, роль обновлена.`;
  }
  const profile = await getUser(ctx.db, userId);
  const nick = generateNickname(newValue, profile ? profile.realName : null)!;
  try {
    await setMemberNick(ctx.db, member, nick, { reason: `Заявка на смену ника #${request.id}` });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `Дело обновлено, но ник на сервере сменить не удалось (иерархия ролей?). Нужный ник: \`${nick}\`.`;
  }
  return `Ник на сервере: \`${nick}\`.`;
}

async function approve(ctx: BotContext, interaction: MessageComponentInteraction, requestId: number) {
  if (!(await staff(ctx, interaction))) return;
  if (!(await reviewChangeRequest(ctx.db, requestId, "APPROVED", interaction.user.id, null))) {
    return reply(interaction, "По этой заявке уже есть решение.");
  }
  await interaction.deferUpdate();
  const request = (await getChangeRequest(ctx.db, requestId))!;
  const note = await apply(ctx, interaction.guild, request, interaction.user);
  await render(ctx, requestId, interaction.message);
  await finish(ctx, request, interaction.user, null);
  await interaction.followUp({
    content: `✅ Заявка #${requestId} одобрена. ${note}`,
    flags: MessageFlags.Ephemeral,
  });
}

async function openReject(ctx: BotContext, interaction: MessageComponentInteraction, requestId: number) {
  if (!(await staff(ctx, interaction))) return;
  const request = await getChangeRequest(ctx.db, requestId);
  if (request === null || request.status !== "PENDING")
    return reply(interaction, "По этой заявке уже есть решение.");
  await interaction.showModal(
    buildModal(`${PREFIX}reject-form:${requestId}`, `Отказ по заявке #${requestId}`, [
      {
        customId: "comment",
        label: "Причина отказа (увидит заявитель)",
        paragraph: true,
        maxLength: REASON_MAX,
        required: false,
      },
    ]),
  );
}

async function reject(ctx: BotContext, interaction: ModalSubmitInteraction, requestId: number) {
  if (!(await staff(ctx, interaction))) return;
  const comment = sanitizeSingleLine(textValue(interaction, "comment"), REASON_MAX) || null;
  if (!(await reviewChangeRequest(ctx.db, requestId, "REJECTED", interaction.user.id, comment))) {
    return reply(interaction, "По этой заявке уже есть решение.");
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await render(ctx, requestId);
  const request = (await getChangeRequest(ctx.db, requestId))!;
  await finish(ctx, request, interaction.user, comment);
  await interaction.editReply({ content: `Заявка #${requestId} отклонена.` });
}

/** Текст ЛС заявителю о решении: [заголовок, текст, цвет]. */
export function decisionDm(request: ChangeRequestRow, comment: string | null): [string, string, number] {
  const approved = request.status === "APPROVED";
  const [emoji, , genitive] = KINDS[request.kind]!;
  const change = `\`${request.oldValue || "—"}\` → \`${request.newValue}\``;
  let text = `${change}\n\n`;
  text += approved ? "Личное дело обновлено." : "Изменения не внесены.";
  if (comment) text += `\n\nКомментарий руководства: ${comment}`;
  const verdict = approved ? "одобрена" : "отклонена";
  return [`${emoji} Заявка на смену ${genitive} ${verdict} · ${BOT_NAME}`, text, STATUS[request.status]![1]];
}

/** Лог и ЛС заявителю после решения. */
async function finish(ctx: BotContext, request: ChangeRequestRow, actor: User, comment: string | null) {
  const approved = request.status === "APPROVED";
  const title = KINDS[request.kind]![1];
  const change = `\`${request.oldValue || "—"}\` → \`${request.newValue}\``;
  await ctx.logger.log("cases", approved ? "change_request_approved" : "change_request_rejected", {
    user: request.userId,
    actor,
    target: request.userId,
    message: `#${request.id} ${title.toLowerCase()}: ${change}`,
    metadata: { "причина отказа": comment },
  });

  const user = ctx.client.users.cache.get(request.userId);
  if (!user) return;
  const [dmTitle, text, color] = decisionDm(request, comment);
  try {
    await user.send({ embeds: [baseEmbed(dmTitle, text, color)] });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("cases", "change_request_dm_failed", {
      user,
      message: `Решение по заявке #${request.id} не доставлено: личные сообщения закрыты`,
    });
  }
}

// ---------- маршрутизация ----------

/** «действие:аргумент» после префикса (partition(":") в Python). */
function split(customId: string): [string, string] {
  const rest = customId.slice(PREFIX.length);
  const colon = rest.indexOf(":");
  return colon === -1 ? [rest, ""] : [rest.slice(0, colon), rest.slice(colon + 1)];
}

export const changerequestsModule: Module = {
  name: "changerequests",
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        if (customId === NICK_ID) return guard(ctx, interaction, () => openNickForm(ctx, interaction));
        if (customId === FACTION_ID) return guard(ctx, interaction, () => openFactionPick(ctx, interaction));
        const [action, arg] = split(customId);
        const requestId = parseDigits(arg);
        if (requestId !== null && action === "approve") {
          return guard(ctx, interaction, () => approve(ctx, interaction, requestId));
        }
        if (requestId !== null && action === "reject") {
          return guard(ctx, interaction, () => openReject(ctx, interaction, requestId));
        }
      },
    },
    {
      kind: "select",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        if (interaction.customId === `${PREFIX}faction-pick`) {
          await guard(ctx, interaction, () => openFactionForm(interaction));
        }
      },
    },
    {
      kind: "modal",
      run: async (ctx, raw) => {
        const interaction = raw as ModalSubmitInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        const [action, arg] = split(customId);
        if (action === "nick-form") {
          return guard(ctx, interaction, () =>
            submit(ctx, interaction, "nick", textValue(interaction, "nick")),
          );
        }
        if (action === "faction-form")
          return guard(ctx, interaction, () => submit(ctx, interaction, "faction", arg));
        const requestId = parseDigits(arg);
        if (action === "reject-form" && requestId !== null) {
          return guard(ctx, interaction, () => reject(ctx, interaction, requestId));
        }
      },
    },
  ],
};
