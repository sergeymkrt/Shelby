/**
 * Модуль bphelp: помощь с заданиями боевого пропуска (cogs/bphelp.py).
 *
 * Кнопка «Нужна помощь с БП» в закреплённой публикации форума → форма (какое задание, что не получается,
 * скриншот по желанию) → заявка-публикация в форуме с тегом «Открыто». Кнопку «Закрыто» может нажать автор
 * заявки или руководство: заявка получает тег «Закрыто», ветка закрывается. Каждый день в 00:00 по МСК бот
 * удаляет все заявки (свои публикации «🆘 …», кроме панели) и их записи. Если бот был выключен в полночь,
 * сброс выполнится сразу после запуска.
 *
 * Кнопки обрабатываются слушателями по custom_id `bphelp:<действие>[:<id>]`, поэтому работают после перезапуска.
 */
import {
  mskIsoformat,
  mskParts,
  parseDigits,
  pyStrip,
  sanitizeSingleLine,
  Setting,
  sliceChars,
} from "@shelby/core";
import {
  addBpTicket,
  closeBpTicket,
  deleteBpTicket,
  deleteBpTicketsBefore,
  getBpTicket,
  getBpTicketByThread,
  setBpTicketMessage,
  toId,
} from "@shelby/db";
import {
  discordErrorText,
  editMessage,
  ensureForumTags,
  findForumTags,
  ForumTagLimitError,
  getGuildMember,
  isManagement,
  resolveChannel,
} from "@shelby/discord";
import {
  DiscordAPIError,
  Events,
  FileUploadBuilder,
  ForumChannel,
  GuildPremiumTier,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThreadChannel,
  type Attachment,
  type GatewayDispatchPayload,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { reply, type RepliableInteraction } from "../framework/reply";
import { on, type BotContext, type Module } from "../framework/types";
import {
  DESCRIPTION_MAX,
  FORM_ID,
  isTicketThread,
  NEW_ID,
  PREFIX,
  resetCutoff,
  TAG_CLOSED,
  TAG_OPEN,
  TAGS,
  ticketComponents,
  ticketEmbed,
  TITLE_MAX,
} from "../shared/bphelp";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const NOT_CONFIGURED = "Форум помощи с БП не настроен: /настройки → «Помощь с БП».";

/** guild.filesize_limit в disnake: без бустов и на 1-м уровне 10 МБ, 2-й — 50 МБ, 3-й — 100 МБ. */
const FILESIZE_LIMIT: Record<number, number> = {
  [GuildPremiumTier.None]: 10_485_760,
  [GuildPremiumTier.Tier1]: 10_485_760,
  [GuildPremiumTier.Tier2]: 52_428_800,
  [GuildPremiumTier.Tier3]: 104_857_600,
};

async function forum(ctx: BotContext): Promise<ForumChannel | null> {
  const channel = await resolveChannel(
    ctx.client,
    toId(await ctx.settings.getSetting(Setting.BP_HELP_FORUM)),
  );
  return channel instanceof ForumChannel ? channel : null;
}

/** Ошибка обработки кнопки или формы (_guard): лог и короткий ответ. */
async function guard(ctx: BotContext, interaction: RepliableInteraction, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const customId = "customId" in interaction ? interaction.customId : "";
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Помощь с БП: ${customId}`,
    });
    const text = "Ошибка при обработке. Подробности в логе ошибок.";
    try {
      if (interaction.replied || interaction.deferred)
        await interaction.followUp({ content: text, flags: MessageFlags.Ephemeral });
      else await interaction.reply({ content: text, flags: MessageFlags.Ephemeral });
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

// ---------- создание ----------

export function buildForm(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(FORM_ID)
    .setTitle("Нужна помощь с БП")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Какое задание")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId("title")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(TITLE_MAX)
            .setPlaceholder("Например: «Выиграть 3 гонки»")
            .setRequired(true),
        ),
      new LabelBuilder()
        .setLabel("Что не получается")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId("description")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(DESCRIPTION_MAX)
            .setRequired(false)
            .setPlaceholder("Где застрял, что уже пробовал"),
        ),
      new LabelBuilder()
        .setLabel("Скриншот задания")
        .setDescription("Необязательно. Картинка PNG, JPG, WEBP или GIF.")
        .setFileUploadComponent(
          new FileUploadBuilder()
            .setCustomId("screenshot")
            .setRequired(false)
            .setMinValues(0)
            .setMaxValues(1),
        ),
    );
}

async function openForm(ctx: BotContext, interaction: MessageComponentInteraction) {
  if ((await forum(ctx)) === null) return reply(interaction, NOT_CONFIGURED);
  await interaction.showModal(buildForm());
}

function textValue(interaction: ModalSubmitInteraction, id: string): string {
  try {
    return interaction.fields.getTextInputValue(id) ?? "";
  } catch {
    return "";
  }
}

/** Первый файл из поля загрузки формы или null (resolved_values.get(id) в disnake). */
function uploadedFile(interaction: ModalSubmitInteraction, id: string): Attachment | null {
  try {
    return interaction.fields.getUploadedFiles(id)?.first() ?? null;
  } catch {
    return null; // поля нет в ответе формы
  }
}

async function submitForm(ctx: BotContext, interaction: ModalSubmitInteraction) {
  const title = sanitizeSingleLine(textValue(interaction, "title"), TITLE_MAX);
  const description = sliceChars(pyStrip(textValue(interaction, "description")), DESCRIPTION_MAX);
  if (!title) return reply(interaction, "Напиши, какое задание. Нажми кнопку ещё раз.");
  const screenshot = uploadedFile(interaction, "screenshot");
  if (screenshot !== null && !IMAGE_TYPES.includes((screenshot.contentType ?? "").split(";")[0]!)) {
    return reply(
      interaction,
      "Скриншот должен быть картинкой (PNG, JPG, WEBP или GIF). Нажми кнопку ещё раз.",
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const target = await forum(ctx);
  if (target === null) {
    await interaction.editReply({ content: `❌ ${NOT_CONFIGURED}` });
    return;
  }
  try {
    await ensureForumTags(target, TAGS);
  } catch (error) {
    // без тегов заявка всё равно создаётся
    if (!(error instanceof DiscordAPIError || error instanceof ForumTagLimitError)) throw error;
  }

  let file: { attachment: Buffer; name: string } | null = null;
  let imageUrl: string | null = null;
  if (screenshot !== null) {
    if (screenshot.size > (FILESIZE_LIMIT[target.guild.premiumTier] ?? FILESIZE_LIMIT[0]!)) {
      await interaction.editReply({ content: "❌ Скриншот слишком большой для Discord." });
      return;
    }
    const ext = screenshot.name.includes(".")
      ? screenshot.name.slice(screenshot.name.lastIndexOf(".") + 1).toLowerCase()
      : "png";
    const name = `screenshot.${ext}`;
    const response = await fetch(screenshot.url);
    if (!response.ok) throw new Error(`Скриншот не скачан: HTTP ${response.status}`);
    file = { attachment: Buffer.from(await response.arrayBuffer()), name };
    imageUrl = `attachment://${name}`;
  }

  const ticketId = await addBpTicket(ctx.db, {
    authorId: interaction.user.id,
    title,
    description: description || null,
  });
  const row = (await getBpTicket(ctx.db, ticketId))!;
  let thread: ThreadChannel;
  try {
    thread = await target.threads.create({
      name: sliceChars(`🆘 ${title}`, 100),
      message: {
        content: interaction.user.toString(),
        embeds: [ticketEmbed(row, imageUrl)],
        components: ticketComponents(row),
        allowedMentions: { parse: [] },
        ...(file ? { files: [file] } : {}),
      },
      appliedTags: findForumTags(target, TAG_OPEN),
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await deleteBpTicket(ctx.db, ticketId);
    await interaction.editReply({ content: `❌ Не удалось создать заявку: ${discordErrorText(error)}` });
    return;
  }
  // Первое сообщение публикации форума имеет тот же ID, что и ветка.
  const jumpUrl = `https://discord.com/channels/${thread.guildId}/${thread.id}/${thread.id}`;
  await setBpTicketMessage(ctx.db, ticketId, thread.id, thread.id);
  try {
    await thread.members.add(interaction.user); // чтобы автору приходили ответы в ветке
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
  await ctx.logger.log("bphelp", "bp_ticket_created", {
    user: interaction.user,
    message: `#${ticketId} «${title}»`,
    jumpLink: jumpUrl,
  });
  await interaction.editReply({
    content: `✅ Заявка создана: ${jumpUrl}\nКогда помогут или справишься сам, нажми «✅ Закрыто».`,
  });
}

// ---------- закрытие ----------

async function close(ctx: BotContext, interaction: MessageComponentInteraction, ticketId: number) {
  let row = await getBpTicket(ctx.db, ticketId);
  if (row === null) return reply(interaction, "Заявка не найдена: её уже удалили.");
  if (row.status !== "OPEN") return reply(interaction, "Заявка уже закрыта.");
  if (
    interaction.user.id !== row.authorId &&
    !(await isManagement(await getGuildMember(interaction, ctx.config.serverId), ctx.env))
  ) {
    return reply(interaction, "Закрыть заявку может только её автор или руководство.");
  }
  if (!(await closeBpTicket(ctx.db, ticketId, interaction.user.id))) {
    return reply(interaction, "Заявка уже закрыта.");
  }
  row = (await getBpTicket(ctx.db, ticketId))!;
  const imageUrl = interaction.message.embeds[0]?.image?.url ?? null;
  await interaction.deferUpdate();
  // Ветка могла уйти в архив сама: editMessage сначала разархивирует её.
  await editMessage(interaction.message, { embeds: [ticketEmbed(row, imageUrl)], components: [] });
  await ctx.logger.log("bphelp", "bp_ticket_closed", {
    user: interaction.user,
    message: `#${ticketId} «${row.title}» (автор <@${row.authorId}>)`,
    jumpLink: interaction.message.url,
  });
  const thread = interaction.channel;
  if (thread instanceof ThreadChannel && thread.parent instanceof ForumChannel) {
    const appliedTags = findForumTags(thread.parent, TAG_CLOSED);
    try {
      await thread.edit({ appliedTags, archived: true, locked: true });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      try {
        // нет права «Управлять ветками»: хотя бы тег и архив
        await thread.edit({ appliedTags, archived: true });
      } catch (err) {
        if (!(err instanceof DiscordAPIError)) throw err;
      }
    }
  }
}

// ---------- ночной сброс ----------

async function purgeForum(
  ctx: BotContext,
  target: ForumChannel,
  cutoff: Date,
  panelId: string | null,
): Promise<[number, number]> {
  const threads = new Map<string, ThreadChannel>();
  const active = await target.guild.channels.fetchActiveThreads();
  for (const thread of active.threads.values()) {
    if (thread.parentId === target.id) threads.set(thread.id, thread);
  }
  let before: ThreadChannel | undefined;
  for (;;) {
    const page = await target.threads.fetchArchived({
      type: "public",
      limit: 100,
      ...(before ? { before } : {}),
    });
    for (const thread of page.threads.values()) threads.set(thread.id, thread);
    const last = [...page.threads.values()].at(-1);
    if (!page.hasMore || last === undefined) break;
    before = last;
  }
  const botId = ctx.client.user!.id;
  let deleted = 0;
  let failed = 0;
  for (const thread of threads.values()) {
    // created_at в disnake: create_timestamp ветки, а у старых веток — время из ID.
    const createdAt = thread.createdTimestamp ?? Number((BigInt(thread.id) >> 22n) + 1420070400000n);
    if (!isTicketThread(thread, botId, panelId) || createdAt >= cutoff.getTime()) continue;
    try {
      await thread.delete("Ночной сброс заявок помощи с БП");
      deleted++;
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      if (error.status !== 404) failed++;
    }
  }
  return [deleted, failed];
}

/**
 * Раз в сутки, в первую минуту после полуночи (или при запуске, если полночь пропущена), удаляет
 * публикации форума, созданные до начала текущих суток, кроме панели.
 */
export async function runReset(ctx: BotContext, now: Date): Promise<void> {
  const today = mskParts(now).date;
  if ((await ctx.settings.getSetting(Setting.BP_HELP_LAST_RESET)) === today) return;
  // Отмечаем день до удаления: ошибка в середине не должна запускать сброс каждую минуту.
  await ctx.settings.setSetting(Setting.BP_HELP_LAST_RESET, today);
  const cutoff = resetCutoff(now);
  const target = await forum(ctx);
  let deleted = 0;
  let failed = 0;
  if (target !== null) {
    const panelId = toId(await ctx.settings.getSetting(Setting.BP_HELP_PANEL));
    [deleted, failed] = await purgeForum(ctx, target, cutoff, panelId);
  }
  // Записи, чьих публикаций уже нет (или форум сменили), тоже убираем.
  await deleteBpTicketsBefore(ctx.db, mskIsoformat(cutoff));
  if (deleted || failed) {
    let text = `Удалено заявок: ${deleted}.`;
    if (failed) {
      text += ` Не удалось удалить: ${failed} — боту нужно право «Управлять ветками» в ${target!.toString()}.`;
    }
    await ctx.logger.log("bphelp", "bp_tickets_reset", { message: text });
  }
}

export const bphelpModule: Module = {
  name: "bphelp",
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        if (customId === NEW_ID) return guard(ctx, interaction, () => openForm(ctx, interaction));
        const rest = customId.slice(PREFIX.length);
        const colon = rest.indexOf(":");
        const action = colon === -1 ? rest : rest.slice(0, colon);
        const ticketId = colon === -1 ? null : parseDigits(rest.slice(colon + 1));
        if (action === "close" && ticketId !== null) {
          await guard(ctx, interaction, () => close(ctx, interaction, ticketId));
        }
      },
    },
    {
      kind: "modal",
      run: async (ctx, raw) => {
        const interaction = raw as ModalSubmitInteraction;
        if (interaction.customId === FORM_ID)
          await guard(ctx, interaction, () => submitForm(ctx, interaction));
      },
    },
  ],
  events: [
    // Публикацию удалили руками — удаляем и запись заявки.
    on(Events.Raw, "on_raw_thread_delete", async (ctx, packet: GatewayDispatchPayload) => {
      if (packet.t !== "THREAD_DELETE") return;
      const row = await getBpTicketByThread(ctx.db, packet.d.id);
      if (row !== null) await deleteBpTicket(ctx.db, row.id);
    }),
  ],
  loops: [
    {
      cog: "BpHelp",
      name: "scheduler",
      intervalMs: 60_000,
      run: async (ctx) => {
        try {
          await runReset(ctx, new Date());
        } catch (error) {
          await ctx.logger.logException("event_error", error, { message: "Ночной сброс заявок помощи с БП" });
        }
      },
    },
  ],
};
