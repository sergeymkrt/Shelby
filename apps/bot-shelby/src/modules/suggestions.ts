/**
 * Модуль suggestions: кнопка «Предложить» → форма → сообщение в канале предложений с анонимным голосованием
 * (👍 / 👎, видно только количество) и кнопками решения для руководства (cogs/suggestions.py).
 * Кнопки и формы обрабатываются по префиксу custom_id `suggest:`, поэтому работают после перезапуска.
 */
import { BOT_NAME, COLORS, pyStrip, sanitizeSingleLine, Setting, sliceChars } from "@shelby/core";
import {
  addSuggestion,
  countOpenSuggestions,
  decideSuggestion,
  deleteSuggestion,
  getIdSetting,
  getSuggestion,
  setSuggestionMessage,
  suggestionVoteCounts,
  voteSuggestion,
  type SuggestionRow,
} from "@shelby/db";
import {
  baseEmbed,
  canModerate,
  discordErrorText,
  editMessage,
  fetchMessage,
  getGuildMember,
  infoEmbed,
  resolveChannel,
  sendTo,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  MessageFlags,
  type EmbedBuilder,
  type Message,
  type MessageComponentInteraction,
  type MessageMentionOptions,
  type ModalSubmitInteraction,
} from "discord.js";
import { reportComponentError } from "../framework/errors";
import { buildModal } from "../framework/modals";
import { send } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";

export const PREFIX = "suggest:";
export const NEW_ID = "suggest:new";

const COOLDOWN_MS = 60_000;
const MAX_OPEN = 3; // активных (без решения руководства) предложений на одного участника
const LIMIT_TEXT =
  `У тебя уже ${MAX_OPEN} активных предложения. Новое можно отправить, когда руководство примет ` +
  "или отклонит одно из них.";
const STATUS: Record<string, [string, number]> = {
  OPEN: ["🗳 Голосование идёт", COLORS.info],
  ACCEPTED: ["✅ Принято руководством", COLORS.success],
  REJECTED: ["❌ Отклонено руководством", COLORS.error],
};
const DECISIONS: Record<string, string> = { accept: "ACCEPTED", reject: "REJECTED" };

/** Время последней подачи по участникам (в памяти, как у старого бота). */
const lastSubmit = new Map<string, number>();

/** Панель подачи: публикует раздел «Предложения» в /настройки. */
export function panelPayload() {
  const embed = infoEmbed(
    "💡 Предложения",
    `Есть идея, как сделать семью ${BOT_NAME} лучше? Нажми кнопку ниже и опиши её.\n\n` +
      "Предложение уйдёт в канал предложений, где все смогут анонимно проголосовать, " +
      "а руководство примет или отклонит его.",
  );
  const button = new ButtonBuilder()
    .setLabel("Предложить")
    .setEmoji("💡")
    .setStyle(ButtonStyle.Success)
    .setCustomId(NEW_ID);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] };
}

export function suggestionEmbed(row: SuggestionRow, up: number, down: number): EmbedBuilder {
  const [label, color] = STATUS[row.status] ?? STATUS.OPEN!;
  const embed = baseEmbed(sliceChars(`💡 ${row.title}`, 256), sliceChars(row.text, 4000), color).addFields(
    { name: "Автор", value: `<@${row.authorId}>`, inline: true },
    { name: "Голоса", value: `👍 ${up}  ·  👎 ${down}`, inline: true },
    { name: "Статус", value: label, inline: true },
  );
  if (row.status !== "OPEN") {
    let decision = `<@${row.decidedBy}>`;
    if (row.decisionComment) decision += `: ${row.decisionComment}`;
    embed.addFields({ name: "Решение", value: sliceChars(decision, 1024), inline: false });
  }
  return embed.setFooter({ text: `Предложение #${row.id} · голосование анонимное` });
}

export function suggestionComponents(row: SuggestionRow, up: number, down: number) {
  if (row.status !== "OPEN") return [];
  const sid = row.id;
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel(String(up))
        .setEmoji("👍")
        .setStyle(ButtonStyle.Success)
        .setCustomId(`${PREFIX}up:${sid}`),
      new ButtonBuilder()
        .setLabel(String(down))
        .setEmoji("👎")
        .setStyle(ButtonStyle.Danger)
        .setCustomId(`${PREFIX}down:${sid}`),
      new ButtonBuilder()
        .setLabel("Принять")
        .setEmoji("✅")
        .setStyle(ButtonStyle.Secondary)
        .setCustomId(`${PREFIX}accept:${sid}`),
      new ButtonBuilder()
        .setLabel("Отклонить")
        .setEmoji("✖️")
        .setStyle(ButtonStyle.Secondary)
        .setCustomId(`${PREFIX}reject:${sid}`),
    ),
  ];
}

async function render(ctx: BotContext, suggestionId: number, message: Message | null = null): Promise<void> {
  const row = await getSuggestion(ctx.db, suggestionId);
  if (!row) return;
  const [up, down] = await suggestionVoteCounts(ctx.db, suggestionId);
  const target = message ?? (await fetchMessage(ctx.client, row.channelId, row.messageId));
  if (target) {
    await editMessage(target, {
      embeds: [suggestionEmbed(row, up, down)],
      components: suggestionComponents(row, up, down),
    });
  }
}

const reply = (interaction: MessageComponentInteraction | ModalSubmitInteraction, text: string) =>
  send(interaction, { content: text, ephemeral: true });

async function openForm(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  if (!(await ctx.settings.getSetting(Setting.SUGGESTIONS_CHANNEL))) {
    await reply(interaction, "Канал предложений ещё не настроен. Напиши руководству.");
    return;
  }
  if ((await countOpenSuggestions(ctx.db, interaction.user.id)) >= MAX_OPEN) {
    await reply(interaction, LIMIT_TEXT);
    return;
  }
  await interaction.showModal(
    buildModal(`${PREFIX}form`, "Предложение", [
      { customId: "title", label: "Коротко: что предлагаешь", maxLength: 100 },
      {
        customId: "text",
        label: "Подробно",
        paragraph: true,
        maxLength: 2000,
        placeholder: "Что именно, зачем и как это сделать",
      },
    ]),
  );
}

async function submit(ctx: BotContext, interaction: ModalSubmitInteraction): Promise<void> {
  const now = performance.now();
  if (now - (lastSubmit.get(interaction.user.id) ?? -Infinity) < COOLDOWN_MS) {
    await reply(interaction, "Предложения можно отправлять не чаще раза в минуту.");
    return;
  }
  const title = sanitizeSingleLine(interaction.fields.getTextInputValue("title") ?? "", 100);
  const text = sliceChars(pyStrip(interaction.fields.getTextInputValue("text") ?? ""), 2000);
  if (!title || !text) {
    await reply(interaction, "Заполни оба поля.");
    return;
  }
  if ((await countOpenSuggestions(ctx.db, interaction.user.id)) >= MAX_OPEN) {
    await reply(interaction, LIMIT_TEXT);
    return;
  }
  const channel = await resolveChannel(
    ctx.client,
    await getIdSetting(ctx.settings, Setting.SUGGESTIONS_CHANNEL),
  );
  if (!channel) {
    await reply(interaction, "Канал предложений недоступен. Напиши руководству.");
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const suggestionId = await addSuggestion(ctx.db, interaction.user.id, title, text);
  const row = (await getSuggestion(ctx.db, suggestionId))!;
  let content: string | undefined;
  let allowedMentions: MessageMentionOptions = { parse: [] };
  const familyRoleId = await getIdSetting(ctx.settings, Setting.FAMILY_ROLE);
  const familyRole =
    interaction.guild && familyRoleId ? interaction.guild.roles.cache.get(familyRoleId) : undefined;
  if (familyRole) {
    content = familyRole.toString();
    allowedMentions = { parse: [], roles: [familyRole.id] };
  }
  let message: Message;
  try {
    message = await sendTo(channel as Parameters<typeof sendTo>[0], title, {
      content,
      embeds: [suggestionEmbed(row, 0, 0)],
      components: suggestionComponents(row, 0, 0),
      allowedMentions,
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await deleteSuggestion(ctx.db, suggestionId);
    await interaction.editReply({ content: `Не удалось отправить предложение: ${discordErrorText(error)}` });
    return;
  }
  lastSubmit.set(interaction.user.id, now);
  await setSuggestionMessage(ctx.db, suggestionId, message.channelId, message.id);
  await ctx.logger.log("suggestions", "suggestion_created", {
    user: interaction.user,
    message: `#${suggestionId} «${title}»`,
    jumpLink: message.url,
  });
  await interaction.editReply({ content: `✅ Предложение отправлено: ${message.url}` });
}

async function vote(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  suggestionId: number,
  value: number,
) {
  const row = await getSuggestion(ctx.db, suggestionId);
  if (!row || row.status !== "OPEN") {
    await reply(interaction, "Голосование по этому предложению закрыто.");
    return;
  }
  const result = await voteSuggestion(ctx.db, suggestionId, interaction.user.id, value);
  await interaction.deferUpdate(); // ответ на кнопку без сообщения, затем правим её сообщение
  await render(ctx, suggestionId, interaction.message);
  const text =
    result === 1 ? "👍 Голос «за» учтён." : result === -1 ? "👎 Голос «против» учтён." : "Голос снят.";
  await interaction.followUp({ content: `${text} Голосование анонимное.`, flags: MessageFlags.Ephemeral });
}

async function openDecision(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  suggestionId: number,
  action: string,
) {
  if (!(await canModerate(await getGuildMember(interaction, ctx.config.serverId), ctx.env))) {
    await reply(interaction, "Принимать и отклонять предложения может только руководство.");
    return;
  }
  const row = await getSuggestion(ctx.db, suggestionId);
  if (!row || row.status !== "OPEN") {
    await reply(interaction, "По этому предложению уже есть решение.");
    return;
  }
  const verb = action === "accept" ? "Принять" : "Отклонить";
  await interaction.showModal(
    buildModal(`${PREFIX}decide:${action}:${suggestionId}`, `${verb} предложение #${suggestionId}`, [
      {
        customId: "comment",
        label: "Комментарий (необязательно)",
        paragraph: true,
        maxLength: 500,
        required: false,
      },
    ]),
  );
}

async function decide(
  ctx: BotContext,
  interaction: ModalSubmitInteraction,
  suggestionId: number,
  action: string,
) {
  if (!(await canModerate(await getGuildMember(interaction, ctx.config.serverId), ctx.env))) {
    await reply(interaction, "Принимать и отклонять предложения может только руководство.");
    return;
  }
  const comment = sliceChars(pyStrip(interaction.fields.getTextInputValue("comment") ?? ""), 500) || null;
  if (!(await decideSuggestion(ctx.db, suggestionId, DECISIONS[action]!, interaction.user.id, comment))) {
    await reply(interaction, "По этому предложению уже есть решение.");
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await render(ctx, suggestionId);
  const row = (await getSuggestion(ctx.db, suggestionId))!;
  const [label, color] = STATUS[row.status]!;
  await ctx.logger.log("suggestions", "suggestion_decided", {
    user: row.authorId,
    actor: interaction.user,
    message: `#${suggestionId} «${row.title}»: ${label}`,
    metadata: { комментарий: comment },
  });

  const author = ctx.client.users.cache.get(row.authorId);
  if (author) {
    const dm = baseEmbed(
      `Твоё предложение в семье ${BOT_NAME}: ${label.split(" ").slice(1).join(" ").toLowerCase()}`,
      `**${row.title}**` + (comment ? `\n\nКомментарий руководства: ${comment}` : ""),
      color,
    );
    try {
      await author.send({ embeds: [dm] });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }
  await interaction.editReply({ content: `Готово: ${label.toLowerCase()}.` });
}

/** Ошибка в кнопке или форме предложений: лог и короткий ответ (_guard). */
async function guard(
  ctx: BotContext,
  interaction: MessageComponentInteraction | ModalSubmitInteraction,
  work: () => Promise<void>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    await reportComponentError(
      ctx,
      interaction,
      error,
      `Предложения: ${interaction.customId}`,
      "Ошибка при обработке. Подробности в логе ошибок.",
    );
  }
}

export const suggestionsModule: Module = {
  name: "suggestions",
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        if (customId === NEW_ID) return guard(ctx, interaction, () => openForm(ctx, interaction));
        const rest = customId.slice(PREFIX.length);
        const action = rest.split(":", 1)[0]!;
        const rawId = rest.slice(action.length + 1);
        if (!/^\d+$/.test(rawId)) return;
        if (action === "up" || action === "down") {
          return guard(ctx, interaction, () =>
            vote(ctx, interaction, Number(rawId), action === "up" ? 1 : -1),
          );
        }
        if (action in DECISIONS)
          return guard(ctx, interaction, () => openDecision(ctx, interaction, Number(rawId), action));
      },
    },
    {
      kind: "modal",
      run: async (ctx, raw) => {
        const interaction = raw as ModalSubmitInteraction;
        const customId = interaction.customId ?? "";
        if (customId === `${PREFIX}form`) return guard(ctx, interaction, () => submit(ctx, interaction));
        const decidePrefix = `${PREFIX}decide:`;
        if (customId.startsWith(decidePrefix)) {
          const rest = customId.slice(decidePrefix.length);
          const action = rest.split(":", 1)[0]!;
          const rawId = rest.slice(action.length + 1);
          if (action in DECISIONS && /^\d+$/.test(rawId)) {
            return guard(ctx, interaction, () => decide(ctx, interaction, Number(rawId), action));
          }
        }
      },
    },
  ],
};
