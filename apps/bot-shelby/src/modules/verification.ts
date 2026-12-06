/**
 * Модуль verification: заявки в семью (cogs/verification старого бота).
 *
 * Панель заявок → выбор фракции → анкета в два шага → приватная ветка заявки с кнопками для рекрутёров:
 * «Взять в работу», «Принять» (семейная роль + доп. роли на выбор), «Отклонить» (без кика: остаются только
 * автороли, новая заявка — после КД). Приветствие в ЛС при входе, закрытие заявок ушедших участников.
 * /rct_stats — статистика рекрутёров (рекрутёр видит только свою). Кнопки с фиксированными custom_id
 * (persistent view старого бота) работают после перезапуска.
 */
import { rememberPanel } from "../shared/panelLocations";
import {
  ageOn,
  BOT_NAME,
  charLength,
  COLORS,
  cooldownEnd,
  cooldownLeft,
  cooldownMinutes,
  FACTION_CHOICES,
  formatMinutes,
  hasYear,
  mskToday,
  parseBirthday,
  parseDigits,
  parseIso,
  parsePeriod,
  periodIso,
  PERIODS,
  pyStrip,
  reasonCounts,
  sanitizeSingleLine,
  sanitizeThreadName,
  Setting,
  sliceChars,
  summarize,
  toIso,
  type Decision,
} from "@shelby/core";
import {
  createOrUpdateDraft,
  finalizeDraft,
  findBlacklist,
  getApplication,
  getApplicationByThread,
  getDraft,
  getIdSetting,
  getOpenApplication,
  getUser,
  lastRejectedAt,
  listOpenApplicationsWithThreads,
  recruiterDecisions,
  setApplicationMessage,
  type ApplicationRow,
} from "@shelby/db";
import {
  baseEmbed,
  canHandleApplications,
  canTakeOverApplications,
  discordErrorText,
  getChiefRecruiterId,
  getGuildMember,
  infoEmbed,
  isManagement,
  isForbidden,
  requires,
  resolveChannel,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  DiscordAPIError,
  Events,
  MessageFlags,
  StringSelectMenuBuilder,
  TextChannel,
  ThreadChannel,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type MessageComponentInteraction,
  type PartialGuildMember,
} from "discord.js";
import { opt } from "../framework/commands";
import { showModal } from "../framework/modals";
import { reply } from "../framework/reply";
import { on, type BotContext, type Module, type PersistentComponent } from "../framework/types";
import { attachView } from "../framework/views";
import {
  buildApplicationEmbed,
  buildWelcomeDm,
  claimedByManagement,
  continueApplication,
  ensureChiefInThread,
  giveApplicantAccess,
  isClosed,
  threadActions,
  verificationPanel,
} from "../shared/applications";
import { notifyStaff } from "../shared/blacklist";
import { applyFactionRole } from "../shared/profile";
import {
  acceptApplication,
  addStaffToThread,
  cancelApplicationsOf,
  claimApplication,
  extraRoleChoices,
  isFamilyMember,
  rejectApplication,
} from "../shared/verificationWorkflow";

function textValue(interaction: { fields: { getTextInputValue(id: string): string } }, id: string): string {
  try {
    return interaction.fields.getTextInputValue(id) ?? "";
  } catch {
    return "";
  }
}

// ---------- Панель и анкета ----------

async function onVerifyPanel(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  if (interaction.guild === null || interaction.guildId !== ctx.config.serverId) {
    await reply(interaction, `Это не сервер ${BOT_NAME}.`);
    return;
  }
  const user = interaction.user;
  const member = await getGuildMember(interaction, ctx.config.serverId);
  const userRow = await getUser(ctx.db, user.id);
  if (userRow && userRow.status === "active" && (await isFamilyMember(ctx, member))) {
    await reply(interaction, "Вы уже участник семьи.");
    return;
  }

  const openApp = await getOpenApplication(ctx.db, user.id);
  if (!openApp) {
    const minutes = cooldownMinutes(await ctx.settings.getSetting(Setting.VERIFY_COOLDOWN, 0));
    const left = cooldownLeft(cooldownEnd(await lastRejectedAt(ctx.db, user.id), minutes));
    if (left) {
      await reply(interaction, `После отказа новую заявку можно подать через ${formatMinutes(left)}.`);
      return;
    }
  }
  if (openApp && ["pending", "claimed"].includes(openApp.status)) {
    await reply(interaction, "У тебя уже есть открытая заявка. Дождись решения персонала.");
  } else if (openApp) {
    await reply(interaction, "У тебя есть черновик заявки. Нажми кнопку ниже, чтобы продолжить.", {
      components: continueApplication(),
    });
  } else {
    await openFactionSelect(ctx, interaction);
  }
}

/** Шаг 0 анкеты (FactionSelectView): фракция из списка, потом открывается часть 1. */
async function openFactionSelect(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const select = new StringSelectMenuBuilder()
    .setCustomId("verify:faction")
    .setPlaceholder("Фракция")
    .addOptions(FACTION_CHOICES.map((name) => ({ label: name, value: name })));
  await reply(interaction, "Выбери свою фракцию, затем откроется анкета.", {
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)],
  });
  const message = await interaction.fetchReply();
  attachView(ctx, message, {
    owner: "FactionSelectView",
    timeoutSeconds: 600,
    handlers: {
      "verify:faction": (i) => openFirstForm(ctx, i, (i as unknown as { values: string[] }).values[0]!),
    },
  });
}

async function openFirstForm(ctx: BotContext, interaction: MessageComponentInteraction, faction: string) {
  await showModal(ctx, interaction, {
    owner: "FirstApplicationModal",
    customId: "med_application_first",
    title: `Заявка ${BOT_NAME} — часть 1 (${faction})`,
    errorReply: "Ошибка при сохранении первой части анкеты.",
    fields: [
      {
        customId: "birthday",
        label: "Дата рождения (ДД.ММ.ГГГГ)",
        minLength: 8,
        maxLength: 10,
        placeholder: "Например: 05.03.2004",
      },
      {
        customId: "real_name",
        label: "Настоящее имя",
        paragraph: true,
        maxLength: 100,
        placeholder: "Имя Фамилия",
      },
    ],
    onSubmit: async (submitted) => {
      await submitted.deferReply({ flags: MessageFlags.Ephemeral });
      const today = mskToday();
      const [birthday, birthdayError] = parseBirthday(textValue(submitted, "birthday"), today);
      if (birthdayError !== null) {
        await submitted.editReply({ content: birthdayError });
        return;
      }
      if (!hasYear(birthday)) {
        await submitted.editReply({
          content: "Укажи дату рождения с годом: ДД.ММ.ГГГГ, например 05.03.2004.",
        });
        return;
      }
      const realName = sanitizeSingleLine(textValue(submitted, "real_name"), 100);
      if (!realName) {
        await submitted.editReply({ content: "Заполни все поля корректно." });
        return;
      }
      const user = submitted.user;
      await createOrUpdateDraft(ctx.db, {
        discordId: user.id,
        username: user.username,
        globalName: user.globalName || user.username,
        age: ageOn(birthday, today),
        faction,
        realName,
        birthday: toIso(birthday),
      });
      const member = await getGuildMember(submitted, ctx.config.serverId);
      if (member) await applyFactionRole(ctx, member, faction);
      await submitted.editReply({
        content: "Часть 1 сохранена. Нажми кнопку ниже, чтобы заполнить вторую часть.",
        components: continueApplication(),
      });
    },
  });
}

async function onContinue(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  if (!(await getDraft(ctx.db, interaction.user.id))) {
    await reply(interaction, "Черновик заявки не найден.");
    return;
  }
  await showModal(ctx, interaction, {
    owner: "SecondApplicationModal",
    customId: "med_application_second",
    title: `Заявка ${BOT_NAME} — часть 2`,
    errorReply: "Ошибка при создании заявки.",
    fields: [
      { customId: "static", label: "Статик", maxLength: 32, placeholder: "Например: 132056" },
      {
        customId: "in_game_nick",
        label: "Ник в игре",
        maxLength: 64,
        placeholder: `Например: Atario ${BOT_NAME}`,
      },
      {
        customId: "source",
        label: "Откуда узнали о семье",
        paragraph: true,
        maxLength: 200,
        placeholder: "Например: друг, форум, Discord",
      },
    ],
    onSubmit: (submitted) => submitApplication(ctx, submitted),
  });
}

async function submitApplication(
  ctx: BotContext,
  interaction: Parameters<NonNullable<Parameters<typeof showModal>[2]["onSubmit"]>>[0],
): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const draft = await getDraft(ctx.db, interaction.user.id);
  if (!draft) {
    await interaction.editReply({ content: "Черновик заявки не найден." });
    return;
  }
  const staticValue = sanitizeSingleLine(textValue(interaction, "static"), 32);
  const inGameNick = sanitizeSingleLine(textValue(interaction, "in_game_nick"), 64);
  const source = sanitizeSingleLine(textValue(interaction, "source"), 200);
  if (!staticValue || !inGameNick || !source) {
    await interaction.editReply({ content: "Заполни все поля корректно." });
    return;
  }

  const verifyChannelId = await getIdSetting(ctx.settings, Setting.VERIFY_CHANNEL);
  const channel = verifyChannelId ? ctx.client.channels.cache.get(verifyChannelId) : undefined;
  if (!(channel instanceof TextChannel)) {
    await interaction.editReply({ content: "Канал верификации не настроен или недоступен." });
    return;
  }

  let thread: ThreadChannel;
  try {
    thread = await channel.threads.create({
      name: sanitizeThreadName(inGameNick),
      type: ChannelType.PrivateThread,
      invitable: false,
      reason: `Заявка в семью ${BOT_NAME}`,
    });
  } catch (error) {
    if (!isForbidden(error)) throw error;
    await interaction.editReply({ content: "У бота нет прав создавать приватные ветки в этом канале." });
    return;
  }

  const member = await getGuildMember(interaction, ctx.config.serverId);
  const accessProblem = member
    ? await giveApplicantAccess(channel, thread, member)
    : "не удалось получить участника сервера";
  await addStaffToThread(ctx, thread, interaction.user.id);

  await finalizeDraft(ctx.db, draft.id, { threadId: thread.id, static: staticValue, inGameNick, source });
  const app = (await getApplication(ctx.db, draft.id))!;
  const message = await thread.send({ embeds: [buildApplicationEmbed(app)], components: threadActions() });
  await setApplicationMessage(ctx.db, app.id, message.id);

  // Человек из ЧС: ветку создаём, но причину в ней не пишем, принять такую заявку нельзя.
  const blacklisted = await findBlacklist(ctx.db, { discordId: interaction.user.id, static: staticValue });
  if (blacklisted.length > 0) {
    await thread.send({
      embeds: [
        baseEmbed(
          "⛔ Человек в чёрном списке семьи",
          `<@${interaction.user.id}>, ты находишься в чёрном списке семьи ${BOT_NAME}, ` +
            "поэтому принять заявку нельзя. Обратись к руководству семьи.",
          COLORS.black,
        ),
      ],
    });
    await notifyStaff(ctx, interaction.user, blacklisted, "подал заявку", thread.url);
  }

  await ctx.logger.log("verification", "application_created", {
    user: interaction.user,
    target: interaction.user,
    message: "Заявка создана",
    metadata: { thread_id: thread.id, app_id: app.id },
    jumpLink: thread.url,
  });

  if (accessProblem) {
    await ctx.logger.log("errors", "applicant_access_error", {
      user: interaction.user,
      message: `Заявитель не добавлен в свою ветку: ${accessProblem}`,
      jumpLink: thread.url,
    });
    await interaction.editReply({
      content:
        "Заявка отправлена, персонал её увидит. Открыть ветку у тебя может не получиться: " +
        "бот не смог выдать доступ. Если персоналу понадобится что-то уточнить, с тобой свяжутся.",
    });
  } else {
    await interaction.editReply({ content: `Заявка отправлена. Твоя ветка: ${thread.toString()}` });
  }
}

// ---------- Кнопки под заявкой ----------

/** [заявка, сотрудник] или null, если заявки нет или не хватает прав (ответ уже отправлен). */
async function threadContext(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
): Promise<[ApplicationRow, GuildMember] | null> {
  const app = await getApplicationByThread(ctx.db, interaction.channelId);
  if (!app) {
    await reply(interaction, "Заявка для этой ветки не найдена.");
    return null;
  }
  const member = await getGuildMember(interaction, ctx.config.serverId);
  if (!(await canHandleApplications(member, ctx.env))) {
    await reply(interaction, "Недостаточно прав.");
    return null;
  }
  return [app, member!];
}

async function onClaim(ctx: BotContext, interaction: MessageComponentInteraction) {
  const context = await threadContext(ctx, interaction);
  if (!context) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await claimApplication(ctx, interaction, ...context);
}

async function onAccept(ctx: BotContext, interaction: MessageComponentInteraction) {
  const context = await threadContext(ctx, interaction);
  if (!context) return;
  const [app] = context;
  if (!isClosed(app)) {
    const choices = await extraRoleChoices(ctx, interaction.guild!);
    if (choices.length > 0) {
      // Есть доп. роли: сначала рекрутёр выбирает, какие выдать, потом подтверждает.
      await openAcceptRoles(
        ctx,
        interaction,
        app,
        choices.map((role) => [role.id, role.name]),
      );
      return;
    }
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await acceptApplication(ctx, interaction, ...context);
}

/** Эфемерный шаг принятия (AcceptRolesView): выбор доп. ролей и подтверждение. */
async function openAcceptRoles(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  app: ApplicationRow,
  choices: [string, string][],
) {
  let chosen: string[] = [];
  const build = () => [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("accept:roles")
        .setPlaceholder("Доп. роли (необязательно)")
        .setMinValues(0)
        .setMaxValues(choices.length)
        .addOptions(
          choices.map(([id, name]) => ({
            label: sliceChars(name, 100),
            value: id,
            default: chosen.includes(id),
          })),
        ),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("accept:confirm").setLabel("Принять").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("accept:cancel").setLabel("Отмена").setStyle(ButtonStyle.Secondary),
    ),
  ];
  await interaction.reply({
    content:
      `Принять <@${app.discordId}>? Отметь доп. роли, если нужны, и нажми «Принять». ` +
      "Семейная роль выдаётся всегда.",
    components: build() as never,
    flags: MessageFlags.Ephemeral,
  });
  const message = await interaction.fetchReply();
  const view = attachView(ctx, message, {
    owner: "AcceptRolesView",
    timeoutSeconds: 300,
    errorReply: "Ошибка при принятии заявки.",
    handlers: {
      "accept:roles": async (i) => {
        chosen = [...(i as unknown as { values: string[] }).values];
        await i.update({ components: build() as never });
      },
      "accept:confirm": async (i) => {
        // Заявку и права проверяем заново: между открытием выбора и подтверждением могло пройти время.
        const current = await getApplicationByThread(ctx.db, i.channelId);
        const member = await getGuildMember(i, ctx.config.serverId);
        if (!current || !(await canHandleApplications(member, ctx.env))) {
          await i.update({ content: "Заявка не найдена или недостаточно прав.", components: [] });
          return;
        }
        const allowed = new Map((await extraRoleChoices(ctx, i.guild!)).map((role) => [role.id, role]));
        const extras = chosen.filter((id) => allowed.has(id)).map((id) => allowed.get(id)!);
        await i.update({ content: "Принимаю…", components: [] });
        view.stop();
        await acceptApplication(ctx, i, current, member!, extras);
      },
      "accept:cancel": async (i) => {
        view.stop();
        await i.update({ content: "Принятие отменено.", components: [] });
      },
    },
  });
}

async function onReject(ctx: BotContext, interaction: MessageComponentInteraction) {
  if (!(await threadContext(ctx, interaction))) return;
  await showModal(ctx, interaction, {
    owner: "RejectModal",
    customId: "med_reject_modal",
    title: `Отклонение заявки ${BOT_NAME}`,
    errorReply: "Ошибка при отклонении заявки.",
    fields: [
      {
        customId: "reject_reason",
        label: "Причина отказа",
        paragraph: true,
        maxLength: 500,
        placeholder: "Укажи причину отказа",
      },
    ],
    onSubmit: async (submitted) => {
      await submitted.deferReply({ flags: MessageFlags.Ephemeral });
      // Права и статус проверяем заново: между кнопкой и отправкой формы могло пройти время.
      const app = await getApplicationByThread(ctx.db, submitted.channelId!);
      if (!app) {
        await submitted.editReply({ content: "Заявка не найдена." });
        return;
      }
      const member = await getGuildMember(submitted, ctx.config.serverId);
      if (!(await canHandleApplications(member, ctx.env))) {
        await submitted.editReply({ content: "Недостаточно прав." });
        return;
      }
      if (isClosed(app)) {
        await submitted.editReply({ content: "Заявка уже обработана." });
        return;
      }
      const reason = sanitizeSingleLine(textValue(submitted, "reject_reason"), 500);
      if (!reason) {
        await submitted.editReply({ content: "Причина не может быть пустой." });
        return;
      }
      await rejectApplication(ctx, submitted, app, member!, reason);
    },
  });
}

const persistent: PersistentComponent[] = [
  {
    customId: "med_verify_panel",
    kind: "button",
    owner: "VerificationPanelView",
    errorReply: "Ошибка при открытии заявки.",
    run: (ctx, i) => onVerifyPanel(ctx, i as MessageComponentInteraction),
  },
  {
    customId: "med_continue_application",
    kind: "button",
    owner: "ContinueApplicationView",
    errorReply: "Ошибка при продолжении анкеты.",
    run: (ctx, i) => onContinue(ctx, i as MessageComponentInteraction),
  },
  ...(
    [
      ["med_claim", onClaim],
      ["med_accept", onAccept],
      ["med_reject", onReject],
    ] as const
  ).map(([customId, run]): PersistentComponent => ({
    customId,
    kind: "button",
    owner: "ThreadActionsView",
    errorReply: "Ошибка действия с заявкой.",
    run: (ctx, i) => run(ctx, i as MessageComponentInteraction),
  })),
];

// ---------- Команды ----------

async function autocompleteApplication(ctx: BotContext, interaction: AutocompleteInteraction): Promise<void> {
  const text = pyStrip(String(interaction.options.getFocused()).toLowerCase());
  const result = new Map<string, string>();
  for (const app of await listOpenApplicationsWithThreads(ctx.db)) {
    const member = app.claimedBy ? (interaction.guild?.members.cache.get(app.claimedBy) ?? null) : null;
    const who = member ? `ведёт ${member.displayName}` : app.claimedBy ? "в работе" : "свободна";
    const label = `#${app.id} · ${app.inGameNick || app.username || app.discordId} · ${who}`;
    if (label.toLowerCase().includes(text)) result.set(sliceChars(label, 100), String(app.id));
    if (result.size >= 25) break;
  }
  await interaction.respond([...result.entries()].map(([name, value]) => ({ name, value })));
}

async function takeOver(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const rawId = interaction.options.getString("заявка", true);
  const appId = parseDigits(rawId);
  const app = appId !== null ? await getApplication(ctx.db, appId) : null;
  if (app === null || !app.threadId) {
    await interaction.editReply({ content: "Заявка не найдена." });
    return;
  }
  if (isClosed(app)) {
    await interaction.editReply({ content: "Заявка уже обработана." });
    return;
  }
  const thread = await resolveChannel(ctx.client, app.threadId);
  if (!(thread instanceof ThreadChannel)) {
    await interaction.editReply({ content: "Ветка заявки недоступна боту." });
    return;
  }
  const member = (await getGuildMember(interaction, ctx.config.serverId))!;
  const management = await isManagement(member, ctx.env);
  if (!management && (await claimedByManagement(interaction.guild!, ctx.env, app))) {
    await interaction.editReply({ content: "Заявку ведёт руководство: перехватить её нельзя." });
    return;
  }
  // Сначала возвращаем в ветку (Chief — через ensureChiefInThread, руководство — напрямую).
  if (!management && (await getChiefRecruiterId(ctx.settings)) === member.id) {
    const problem = await ensureChiefInThread(ctx, thread, app.discordId);
    if (problem) {
      await interaction.editReply({ content: `Не удалось открыть доступ к ветке: ${problem}.` });
      return;
    }
  } else {
    try {
      await thread.members.add(member);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      await interaction.editReply({ content: `Не удалось добавить в ветку: ${discordErrorText(error)}.` });
      return;
    }
  }
  await claimApplication(ctx, interaction, app, member, thread);
}

function clip(lines: string[], limit: number, empty: string): string {
  let text = "";
  for (const [i, line] of lines.entries()) {
    if (charLength(text) + charLength(line) + 1 > limit - 20) return `${text}\n…и ещё ${lines.length - i}`;
    text = text ? `${text}\n${line}` : line;
  }
  return text || empty;
}

function reasonsField(rows: Decision[]): string {
  const lines = reasonCounts(rows).map(([reason, count]) => `\`${count}×\` ${sliceChars(reason, 150)}`);
  return clip(lines, 1024, "Отказов нет.");
}

/** ДД.ММ.ГГ даты решения. */
function shortDate(iso: string): string {
  const date = parseIso(iso);
  if (date === null) return "—";
  const msk = new Date(date.getTime() + 3 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(msk.getUTCDate())}.${pad(msk.getUTCMonth() + 1)}.${pad(msk.getUTCFullYear() % 100)}`;
}

export function recruiterEmbed(
  rows: Decision[],
  recruiter: { mention: string; displayName: string },
  label: string,
) {
  const stats = summarize(rows);
  const accepted = stats[0]?.accepted ?? 0;
  const rejected = stats[0]?.rejected ?? 0;
  const embed = infoEmbed(
    sliceChars(`📋 Статистика рекрутёра: ${recruiter.displayName}`, 256),
    `${recruiter.mention}, ${label}\n\n✅ Принято: **${accepted}**\n❌ Отказано: **${rejected}**\n` +
      `Всего решений: **${accepted + rejected}**`,
  );
  embed.addFields({ name: "Причины отказов", value: reasonsField(rows), inline: false });
  const recent = rows
    .filter((r) => r.status === "rejected")
    .map(
      (r) =>
        `\`${shortDate(r.updatedAt)}\` <@${r.discordId}> — ${sliceChars(r.rejectReason || "без причины", 100)}`,
    );
  if (recent.length > 0) {
    embed.addFields({ name: "Последние отказы", value: clip(recent.slice(0, 15), 1024, ""), inline: false });
  }
  return embed;
}

export function overviewEmbed(rows: Decision[], label: string) {
  const stats = summarize(rows);
  const lines = stats.map(
    (s, i) => `\`${i + 1}.\` <@${s.userId}> — принял **${s.accepted}** · отказал **${s.rejected}**`,
  );
  const embed = infoEmbed(
    `📋 Статистика рекрутёров ${label}`,
    clip(lines, 4000, "За этот период решений по заявкам нет."),
  );
  const totalAccepted = stats.reduce((n, s) => n + s.accepted, 0);
  const totalRejected = stats.reduce((n, s) => n + s.rejected, 0);
  embed.addFields(
    { name: "Итого", value: `Принято: ${totalAccepted} · отказано: ${totalRejected}`, inline: false },
    { name: "Причины отказов", value: reasonsField(rows), inline: false },
  );
  embed.setFooter({ text: "Подробно по одному рекрутёру — параметр «рекрутёр»." });
  return embed;
}

async function recruiterStats(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const management = await isManagement(await getGuildMember(interaction, ctx.config.serverId), ctx.env);
  const optionUser = interaction.options.getUser("рекрутёр");
  const optionMember = interaction.options.getMember("рекрутёр") as GuildMember | null;
  let recruiter: { id: string; mention: string; displayName: string } | null = optionUser
    ? {
        id: optionUser.id,
        mention: optionUser.toString(),
        displayName: (optionMember ?? optionUser).displayName,
      }
    : null;
  if (!management) {
    if (recruiter !== null && recruiter.id !== interaction.user.id) {
      await interaction.reply({
        content: "Рекрутёр видит только свою статистику.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const self = interaction.member as GuildMember | null;
    recruiter = {
      id: interaction.user.id,
      mention: interaction.user.toString(),
      displayName: self?.displayName ?? interaction.user.displayName,
    };
  }
  const period = parsePeriod(
    interaction.options.getString("период") ?? "all",
    interaction.options.getString("с"),
    interaction.options.getString("по"),
  );
  if (period.error !== null) {
    await interaction.reply({ content: period.error, flags: MessageFlags.Ephemeral });
    return;
  }
  const rows = (await recruiterDecisions(ctx.db, {
    since: periodIso(period.since),
    until: periodIso(period.until),
    staffId: recruiter?.id ?? null,
  })) as Decision[];
  const embed = recruiter ? recruiterEmbed(rows, recruiter, period.label) : overviewEmbed(rows, period.label);
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

// ---------- События ----------

/** Приветствие в ЛС со ссылкой на канал верификации. */
async function onMemberJoin(ctx: BotContext, member: GuildMember): Promise<void> {
  if (member.guild.id !== ctx.config.serverId || member.user.bot) return;
  if (!(await ctx.settings.getSetting(Setting.WELCOME_DM_ENABLED, true))) return;
  const payload = await buildWelcomeDm(ctx, member.guild, member);
  if (payload === null) return;
  try {
    await member.send(payload);
    await ctx.logger.log("members", "welcome_dm_sent", { user: member, message: "Приветствие отправлено" });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("members", "welcome_dm_failed", {
      user: member,
      message: "Не удалось написать в ЛС: личные сообщения закрыты",
    });
  }
}

/**
 * Chief рекрутёров убрали из открытой ветки заявки (вручную или другим ботом) — возвращаем: иначе
 * приватную ветку он не увидит и не сможет перехватить заявку. Если заявку ведёт руководство,
 * Chief убран намеренно и не возвращается.
 */
async function onThreadMemberRemove(ctx: BotContext, thread: ThreadChannel, memberId: string): Promise<void> {
  if (thread.guild.id !== ctx.config.serverId || thread.archived) return;
  if (memberId !== (await getChiefRecruiterId(ctx.settings))) return;
  const app = await getApplicationByThread(ctx.db, thread.id);
  if (!app || isClosed(app) || app.discordId === memberId) return;
  if (await claimedByManagement(thread.guild, ctx.env, app)) return;
  const problem = await ensureChiefInThread(ctx, thread, app.discordId);
  await ctx.logger.log("threads", problem === null ? "chief_readded" : "chief_readd_failed", {
    user: memberId,
    message:
      problem === null
        ? "Chief рекрутёров возвращён в ветку заявки"
        : `Не удалось вернуть Chief рекрутёров в ветку заявки: ${problem}`,
    jumpLink: thread.url,
  });
}

export const verificationModule: Module = {
  name: "verification",
  persistent,
  commands: [
    {
      name: "панель-заявок",
      description: "Выложить панель подачи заявки",
      guildOnly: true,
      checks: [requires(canHandleApplications)],
      run: async (ctx, interaction) => {
        const channel = interaction.channel as TextChannel;
        await rememberPanel(ctx, "verification", await channel.send(verificationPanel()));
        await interaction.reply({ content: "Панель заявок отправлена.", flags: MessageFlags.Ephemeral });
      },
    },
    {
      name: "заявка-перехватить",
      description: "Перехватить заявку на верификацию, даже если тебя нет в её ветке",
      guildOnly: true,
      options: [opt.string("заявка", "Открытая заявка", { required: true, autocomplete: true })],
      checks: [
        requires(canTakeOverApplications, "Перехватывать заявки могут Chief рекрутёров и руководство."),
      ],
      autocomplete: { заявка: autocompleteApplication },
      run: takeOver,
    },
    {
      name: "rct_stats",
      description: "Статистика рекрутёров: принятые, отказы и причины отказов",
      guildOnly: true,
      options: [
        opt.user("рекрутёр", "Чья статистика (по умолчанию: руководству — все, рекрутёру — своя)"),
        opt.string("период", "За какой срок", {
          choices: Object.entries(PERIODS).map(([name, value]) => ({ name, value })),
        }),
        opt.string("с", "С даты ДД.ММ.ГГГГ (важнее периода)", { max_length: 10 }),
        opt.string("по", "По дату ДД.ММ.ГГГГ включительно (важнее периода)", { max_length: 10 }),
      ],
      checks: [requires(canHandleApplications, "Статистику смотрят рекрутёры (только свою) и руководство.")],
      run: recruiterStats,
    },
  ],
  events: [
    on(Events.GuildMemberAdd, "on_member_join", (ctx, member: GuildMember) => onMemberJoin(ctx, member)),
    on(Events.ThreadMembersUpdate, "on_raw_thread_member_remove", async (ctx, _added, removed, thread) => {
      for (const memberId of removed.keys()) await onThreadMemberRemove(ctx, thread, memberId);
    }),
    // Ушедший участник: закрытие его заявок, иначе после перезахода он не сможет подать анкету заново.
    // Статус «Ушёл» в деле и сводку руководству делает модуль departures.
    on(
      Events.GuildMemberRemove,
      "on_member_remove",
      async (ctx, member: GuildMember | PartialGuildMember) => {
        if (member.guild.id !== ctx.config.serverId) return;
        await cancelApplicationsOf(ctx, member);
      },
    ),
  ],
};
