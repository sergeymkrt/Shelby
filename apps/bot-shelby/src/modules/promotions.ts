/**
 * Модуль promotions: повышение после смены фамилии.
 *
 * Тех, кого приняли на 1 ранг до смены фамилии (роль Setting.PROMOTION_ROLE), панель пускает подать заявку:
 * новый ник в игре и скриншот УДО или паспорта. Заявка приходит в канал «Запрос на повышение»
 * (Setting.PROMOTION_CHANNEL) с тегом Chief рекрутёров и ролей руководства. Решают руководство, Chief
 * рекрутёров и рекрутёры (canHandleApplications): при одобрении выбирают роли из «Доп. ролей при принятии»,
 * бот выдаёт их, снимает остальные доп. роли и роль 1 ранга, обновляет ник в деле и на сервере.
 * Результат — заявителю в ЛС. Одна заявка за раз; после отказа можно подать снова.
 *
 * Кнопки и формы обрабатываются слушателями по префиксу custom_id `promo:`, поэтому работают после перезапуска.
 */
import {
  compareIds,
  generateNickname,
  parseDigits,
  sanitizeSingleLine,
  Setting,
  sliceChars,
} from "@shelby/core";
import {
  addCaseHistory,
  addPromotionRequest,
  cancelPromotionRequest,
  getIdSetting,
  getIdsSetting,
  getPromotionRequest,
  getUser,
  parseGivenRoles,
  pendingPromotionRequest,
  reviewPromotionRequest,
  saveUserProfile,
  setPromotionRequestMessage,
  toId,
  type PromotionRequestRow,
} from "@shelby/db";
import {
  baseEmbed,
  canHandleApplications,
  discordErrorText,
  editMessage,
  fetchMessage,
  getChiefRecruiterId,
  getGuildMember,
  resolveChannel,
  sendTo,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Attachment,
  type Guild,
  type GuildMember,
  type Message,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
  type Role,
  type User,
} from "discord.js";
import { buildModal } from "../framework/modals";
import { send, type RepliableInteraction } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";
import { attachView } from "../framework/views";
import { fetchMember, setMemberNick } from "../shared/nickname";
import { ensureProfile } from "../shared/profile";
import {
  APPLY_ID,
  FORM_ID,
  PREFIX,
  requestComponents,
  requestEmbed,
  rolesToRemove,
  screenshotFileName,
  STATUS,
} from "../shared/promotions";
import { extraRoleChoices } from "../shared/verificationWorkflow";

const NICK_MAX = 32;
const REASON_MAX = 300;
const NOT_STAFF = "Решать заявки на повышение могут руководство, Chief рекрутёров и рекрутёры.";
const DECIDED = "По этой заявке уже есть решение.";

const reply = (interaction: RepliableInteraction, text: string) =>
  send(interaction, { content: text, ephemeral: true });

function textValue(interaction: ModalSubmitInteraction, id: string): string {
  try {
    return interaction.fields.getTextInputValue(id) ?? "";
  } catch {
    return "";
  }
}

function uploadedImage(interaction: ModalSubmitInteraction): Attachment | null {
  try {
    return interaction.fields.getUploadedFiles("screenshot")?.first() ?? null;
  } catch {
    return null;
  }
}

async function guard(ctx: BotContext, interaction: RepliableInteraction, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const customId = "customId" in interaction ? interaction.customId : "";
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Заявки на повышение: ${customId}`,
    });
    try {
      await reply(interaction, "Ошибка при обработке. Подробности в логе ошибок.");
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

function jumpUrl(guildId: string | null, row: Pick<PromotionRequestRow, "channelId" | "messageId">): string {
  if (!row.channelId || !row.messageId) return "";
  return `https://discord.com/channels/${guildId ?? "@me"}/${row.channelId}/${row.messageId}`;
}

// ---------- подача ----------

/** Можно ли подать заявку. null — можно, иначе текст отказа. */
async function cannotApply(ctx: BotContext, interaction: RepliableInteraction): Promise<string | null> {
  const roleId = await getIdSetting(ctx.settings, Setting.PROMOTION_ROLE);
  const channelId = await getIdSetting(ctx.settings, Setting.PROMOTION_CHANNEL);
  if (!roleId || !channelId) return "Заявки на повышение ещё не настроены. Напиши руководству.";
  const member = await getGuildMember(interaction, ctx.config.serverId);
  if (!member?.roles.cache.has(roleId)) {
    return "Эта панель — для тех, кого приняли на 1 ранг до смены фамилии.";
  }
  const pending = await pendingPromotionRequest(ctx.db, interaction.user.id);
  if (pending !== null) {
    const link = jumpUrl(interaction.guildId, pending);
    return `У тебя уже есть заявка на повышение #${pending.id}${link ? ` (${link})` : ""}, дождись решения.`;
  }
  return null;
}

async function openForm(ctx: BotContext, interaction: MessageComponentInteraction) {
  const problem = await cannotApply(ctx, interaction);
  if (problem) return reply(interaction, problem);
  const profile = await getUser(ctx.db, interaction.user.id);
  const nickInput = new TextInputBuilder()
    .setCustomId("nick")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(NICK_MAX)
    .setRequired(true)
    .setPlaceholder(profile?.inGameNick || "Имя Фамилия");
  const modal = new ModalBuilder()
    .setCustomId(FORM_ID)
    .setTitle("Повышение после смены фамилии")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Новый ник в игре")
        .setDescription("Ник с новой фамилией, как в игре")
        .setTextInputComponent(nickInput),
      new LabelBuilder()
        .setLabel("Скриншот")
        .setDescription("УДО или паспорт, где видна новая фамилия")
        .setFileUploadComponent(
          new FileUploadBuilder().setCustomId("screenshot").setRequired(true).setMaxValues(1),
        ),
    );
  await interaction.showModal(modal);
}

/** Роли руководства для тега в заявке. */
function managementRoles(guild: Guild | null, ids: Set<string>): Role[] {
  return [...ids]
    .sort(compareIds)
    .map((id) => guild?.roles.cache.get(id))
    .filter((role): role is Role => role !== undefined);
}

async function readImage(image: Attachment): Promise<Buffer | null> {
  try {
    const response = await fetch(image.url);
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function submit(ctx: BotContext, interaction: ModalSubmitInteraction) {
  const newNick = sanitizeSingleLine(textValue(interaction, "nick"), NICK_MAX);
  if (!newNick) return reply(interaction, "Укажи новый ник в игре.");
  const image = uploadedImage(interaction);
  if (image === null) return reply(interaction, "Приложи скриншот УДО или паспорта.");
  if (!(image.contentType ?? "").startsWith("image/")) {
    return reply(interaction, "Скриншот должен быть картинкой (png, jpg, webp…).");
  }
  const problem = await cannotApply(ctx, interaction);
  if (problem) return reply(interaction, problem);
  const channel = await resolveChannel(
    ctx.client,
    toId(await ctx.settings.getSetting(Setting.PROMOTION_CHANNEL)),
  );
  if (channel === null)
    return reply(interaction, "Канал запросов на повышение недоступен. Напиши руководству.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  // Ссылка на загруженный в форму файл живёт недолго: прикладываем сам файл к сообщению заявки.
  const bytes = await readImage(image);
  if (bytes === null) {
    await interaction.editReply({ content: "Не удалось загрузить скриншот. Попробуй ещё раз." });
    return;
  }
  const guild = interaction.guild;
  const profile = guild ? await ensureProfile(ctx, guild, interaction.user) : null;
  const fileName = screenshotFileName(image.name);
  const requestId = await addPromotionRequest(ctx.db, {
    userId: interaction.user.id,
    oldNick: profile?.inGameNick ?? null,
    newNick,
    screenshotName: fileName,
  });
  const request = (await getPromotionRequest(ctx.db, requestId))!;

  const roles = managementRoles(guild, await getIdsSetting(ctx.settings, Setting.MANAGEMENT_ROLES));
  const chiefId = await getChiefRecruiterId(ctx.settings);
  const mentions = [...(chiefId ? [`<@${chiefId}>`] : []), ...roles.map((role) => role.toString())];
  const displayName =
    (interaction.member && "displayName" in interaction.member ? interaction.member.displayName : null) ??
    interaction.user.displayName;
  let message: Message;
  try {
    message = await sendTo(channel as Parameters<typeof sendTo>[0], `Повышение: ${displayName}`, {
      ...(mentions.length > 0 ? { content: mentions.join(" ") } : {}),
      embeds: [requestEmbed(request, profile?.realName ?? null)],
      components: requestComponents(request),
      files: [{ attachment: bytes, name: fileName }],
      allowedMentions: { users: chiefId ? [chiefId] : [], roles: roles.map((role) => role.id) },
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await cancelPromotionRequest(ctx.db, requestId);
    await interaction.editReply({ content: `Не удалось отправить заявку: ${discordErrorText(error)}` });
    return;
  }
  await setPromotionRequestMessage(ctx.db, requestId, message.channelId, message.id);
  await ctx.logger.log("verification", "promotion_request_created", {
    user: interaction.user,
    target: interaction.user,
    message: `Заявка на повышение #${requestId}: ник \`${request.oldNick || "—"}\` → \`${newNick}\``,
    jumpLink: message.url,
  });
  await interaction.editReply({
    content: `✅ Заявка на повышение #${requestId} отправлена. Результат придёт в личные сообщения.`,
  });
}

// ---------- решение ----------

async function staffMember(ctx: BotContext, interaction: RepliableInteraction): Promise<GuildMember | null> {
  const member = await getGuildMember(interaction, ctx.config.serverId);
  if (await canHandleApplications(member, ctx.env)) return member;
  await reply(interaction, NOT_STAFF);
  return null;
}

async function render(ctx: BotContext, requestId: number, message: Message | null = null): Promise<void> {
  const request = await getPromotionRequest(ctx.db, requestId);
  if (request === null) return;
  const profile = await getUser(ctx.db, request.userId);
  const target = message ?? (await fetchMessage(ctx.client, request.channelId, request.messageId));
  if (target === null) return;
  try {
    await editMessage(target, {
      embeds: [requestEmbed(request, profile?.realName ?? null, parseGivenRoles(request.givenRoles))],
      components: requestComponents(request),
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error; // сообщение удалено: решение в БД важнее
  }
}

/** Шаг одобрения: эфемерный выбор ролей из «Доп. ролей при принятии» и подтверждение. */
async function openApprove(ctx: BotContext, interaction: MessageComponentInteraction, requestId: number) {
  if ((await staffMember(ctx, interaction)) === null) return;
  const request = await getPromotionRequest(ctx.db, requestId);
  if (request === null || request.status !== "PENDING") return reply(interaction, DECIDED);
  const choices = await extraRoleChoices(ctx, interaction.guild!);
  if (choices.length === 0) {
    return reply(
      interaction,
      "Нет ролей на выбор: настрой «Доп. роли при принятии» (`/настройки` → «Семейные роли»). " +
        "Роли должны быть ниже роли бота.",
    );
  }
  let chosen: string[] = [];
  const build = () => [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("promo-approve:roles")
        .setPlaceholder("Роли, на которые повысить")
        .setMinValues(1)
        .setMaxValues(choices.length)
        .addOptions(
          choices.map((role) => ({
            label: sliceChars(role.name, 100),
            value: role.id,
            default: chosen.includes(role.id),
          })),
        ),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("promo-approve:confirm")
        .setLabel("Повысить")
        .setStyle(ButtonStyle.Success)
        .setDisabled(chosen.length === 0),
      new ButtonBuilder()
        .setCustomId("promo-approve:cancel")
        .setLabel("Отмена")
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
  await interaction.reply({
    content:
      `Повысить <@${request.userId}> (заявка #${requestId})? Выбери роли и нажми «Повысить». ` +
      "Остальные доп. роли и роль 1 ранга снимутся.",
    components: build() as never,
    flags: MessageFlags.Ephemeral,
  });
  const reviewMessage = await interaction.fetchReply();
  const view = attachView(ctx, reviewMessage, {
    owner: "PromotionApproveView",
    timeoutSeconds: 300,
    errorReply: "Ошибка при одобрении заявки.",
    handlers: {
      "promo-approve:roles": async (i) => {
        chosen = [...(i as unknown as { values: string[] }).values];
        await i.update({ components: build() as never });
      },
      "promo-approve:confirm": async (i) => {
        // Права и роли проверяем заново: между открытием выбора и подтверждением могло пройти время.
        const member = await getGuildMember(i, ctx.config.serverId);
        if (!(await canHandleApplications(member, ctx.env))) {
          await i.update({ content: NOT_STAFF, components: [] });
          return;
        }
        const allowed = new Map((await extraRoleChoices(ctx, i.guild!)).map((role) => [role.id, role]));
        const roles = chosen.filter((id) => allowed.has(id)).map((id) => allowed.get(id)!);
        if (roles.length === 0) {
          await i.update({ content: "Выбранных ролей больше нет в настройках.", components: [] });
          return;
        }
        view.stop();
        await i.update({ content: "Повышаю…", components: [] });
        const result = await approve(ctx, i.guild!, requestId, i.user, roles);
        await i.editReply({ content: result });
        if (result.startsWith("✅")) await render(ctx, requestId, interaction.message);
      },
      "promo-approve:cancel": async (i) => {
        view.stop();
        await i.update({ content: "Одобрение отменено.", components: [] });
      },
    },
  });
}

/** Выдаёт роли и снимает лишние. Возвращает текст проблемы или null. */
async function changeRoles(ctx: BotContext, member: GuildMember, roles: Role[], requestId: number) {
  const reason = `Повышение после смены фамилии, заявка #${requestId}`;
  const toAdd = roles.filter((role) => !member.roles.cache.has(role.id));
  const removeIds = rolesToRemove(
    member.roles.cache.keys(),
    await getIdsSetting(ctx.settings, Setting.FAMILY_EXTRA_ROLES),
    await getIdSetting(ctx.settings, Setting.PROMOTION_ROLE),
    roles.map((role) => role.id),
  );
  const problems: string[] = [];
  // add и remove со списком перезаписывают все роли по кэшу участника, а кэш `member` после add не
  // обновляется: снимать нужно от участника, которого вернул add, иначе выданные роли пропадут.
  let current = member;
  try {
    if (toAdd.length > 0) current = await member.roles.add(toAdd, reason);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    problems.push(`роли не выданы: ${discordErrorText(error)}`);
  }
  try {
    if (removeIds.length > 0) await current.roles.remove(removeIds, reason);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    problems.push(`старые роли не сняты: ${discordErrorText(error)}`);
  }
  if (problems.length === 0) return { removed: removeIds, problem: null };
  const problem = `${problems.join("; ")}. Проверь иерархию ролей бота.`;
  await ctx.logger.log("errors", "promotion_roles_error", {
    user: member,
    message: `Повышение по заявке #${requestId}: ${problem}`,
  });
  return { removed: removeIds, problem };
}

/** Одобряет заявку: роли, ник в деле и на сервере, ЛС. Возвращает ответ проверяющему. */
async function approve(
  ctx: BotContext,
  guild: Guild,
  requestId: number,
  actor: User,
  roles: Role[],
): Promise<string> {
  const request = await getPromotionRequest(ctx.db, requestId);
  if (request === null || request.status !== "PENDING") return DECIDED;
  const member = await fetchMember(guild, request.userId);
  if (member === null) return "Заявителя нет на сервере. Отклони заявку.";
  const decided = await reviewPromotionRequest(ctx.db, requestId, {
    status: "APPROVED",
    by: actor.id,
    comment: null,
    givenRoles: roles.map((role) => role.id),
  });
  if (!decided) return DECIDED;

  const { removed, problem } = await changeRoles(ctx, member, roles, requestId);

  const profile = await ensureProfile(ctx, guild, member);
  const oldNick = profile?.inGameNick ?? request.oldNick;
  await saveUserProfile(ctx.db, member.id, { inGameNick: request.newNick });
  if ((oldNick ?? "") !== request.newNick) {
    await addCaseHistory(ctx.db, {
      userId: member.id,
      action: "nick_changed",
      oldValue: oldNick,
      newValue: request.newNick,
      authorId: actor.id,
      reason: `Заявка на повышение #${requestId}`,
    });
  }
  await addCaseHistory(ctx.db, {
    userId: member.id,
    action: "promoted",
    oldValue:
      removed.length > 0 ? removed.map((id) => guild.roles.cache.get(id)?.name ?? id).join(", ") : null,
    newValue: roles.map((role) => role.name).join(", "),
    authorId: actor.id,
    reason: `Заявка на повышение #${requestId}`,
  });

  let nickNote: string;
  const nick = generateNickname(request.newNick, profile?.realName ?? null)!;
  try {
    await setMemberNick(ctx.db, member, nick, { reason: `Заявка на повышение #${requestId}` });
    nickNote = `Ник на сервере: \`${nick}\`.`;
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    nickNote = `Ник на сервере сменить не удалось (иерархия ролей?). Нужный ник: \`${nick}\`.`;
  }

  const rolesText = roles.map((role) => role.toString()).join(", ");
  await ctx.logger.log("verification", "promotion_request_approved", {
    user: member,
    actor,
    target: member,
    message: `Заявка на повышение #${requestId} одобрена: ${rolesText}`,
    metadata: {
      ник: `${oldNick || "—"} → ${request.newNick}`,
      "сняты роли": removed.length > 0 ? removed.map((id) => `<@&${id}>`).join(", ") : null,
      проблема: problem,
    },
    jumpLink: jumpUrl(guild.id, request),
  });
  await notify(ctx, request.userId, true, `Тебе выданы роли: ${roles.map((r) => r.name).join(", ")}.`);
  let text = `✅ Заявка #${requestId} одобрена. Роли: ${rolesText}. ${nickNote}`;
  if (problem) text += `\n⚠️ ${problem}`;
  return text;
}

async function openReject(ctx: BotContext, interaction: MessageComponentInteraction, requestId: number) {
  if ((await staffMember(ctx, interaction)) === null) return;
  const request = await getPromotionRequest(ctx.db, requestId);
  if (request === null || request.status !== "PENDING") return reply(interaction, DECIDED);
  await interaction.showModal(
    buildModal(`${PREFIX}reject-form:${requestId}`, `Отказ по заявке #${requestId}`, [
      {
        customId: "comment",
        label: "Причина отказа (увидит заявитель)",
        paragraph: true,
        maxLength: REASON_MAX,
        required: true,
      },
    ]),
  );
}

async function reject(ctx: BotContext, interaction: ModalSubmitInteraction, requestId: number) {
  if ((await staffMember(ctx, interaction)) === null) return;
  const comment = sanitizeSingleLine(textValue(interaction, "comment"), REASON_MAX);
  if (!comment) return reply(interaction, "Укажи причину отказа.");
  const decided = await reviewPromotionRequest(ctx.db, requestId, {
    status: "REJECTED",
    by: interaction.user.id,
    comment,
  });
  if (!decided) return reply(interaction, DECIDED);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await render(ctx, requestId);
  const request = (await getPromotionRequest(ctx.db, requestId))!;
  await ctx.logger.log("verification", "promotion_request_rejected", {
    user: request.userId,
    actor: interaction.user,
    target: request.userId,
    message: `Заявка на повышение #${requestId} отклонена`,
    metadata: { причина: comment },
    jumpLink: jumpUrl(interaction.guildId, request),
  });
  await notify(
    ctx,
    request.userId,
    false,
    `Причина: ${comment}\n\nИсправь и подай заявку снова через панель повышения.`,
  );
  await interaction.editReply({ content: `Заявка #${requestId} отклонена.` });
}

/** Текст ЛС заявителю о решении: [заголовок, цвет]. */
export function decisionTitle(approved: boolean): [string, number] {
  return approved
    ? ["⬆️ Заявка на повышение одобрена", STATUS.APPROVED![1]]
    : ["⬆️ Заявка на повышение отклонена", STATUS.REJECTED![1]];
}

async function notify(ctx: BotContext, userId: string, approved: boolean, text: string): Promise<void> {
  let user: User;
  try {
    user = await ctx.client.users.fetch(userId);
  } catch {
    return;
  }
  const [title, color] = decisionTitle(approved);
  try {
    await user.send({ embeds: [baseEmbed(title, text, color)] });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("verification", "promotion_dm_failed", {
      user,
      message: "Решение по заявке на повышение не доставлено: личные сообщения закрыты",
    });
  }
}

// ---------- маршрутизация ----------

/** «действие:аргумент» после префикса. */
function split(customId: string): [string, string] {
  const rest = customId.slice(PREFIX.length);
  const colon = rest.indexOf(":");
  return colon === -1 ? [rest, ""] : [rest.slice(0, colon), rest.slice(colon + 1)];
}

export const promotionsModule: Module = {
  name: "promotions",
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        if (customId === APPLY_ID) return guard(ctx, interaction, () => openForm(ctx, interaction));
        const [action, arg] = split(customId);
        const requestId = parseDigits(arg);
        if (requestId === null) return;
        if (action === "approve")
          return guard(ctx, interaction, () => openApprove(ctx, interaction, requestId));
        if (action === "reject")
          return guard(ctx, interaction, () => openReject(ctx, interaction, requestId));
      },
    },
    {
      kind: "modal",
      run: async (ctx, raw) => {
        const interaction = raw as ModalSubmitInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        if (customId === FORM_ID) return guard(ctx, interaction, () => submit(ctx, interaction));
        const [action, arg] = split(customId);
        const requestId = parseDigits(arg);
        if (action === "reject-form" && requestId !== null) {
          return guard(ctx, interaction, () => reject(ctx, interaction, requestId));
        }
      },
    },
  ],
};
