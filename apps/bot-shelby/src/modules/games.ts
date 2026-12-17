/**
 * Модуль games: анонсы игр (cogs/games.py).
 *
 * /игра <игра> <время> [дополнительно] публикует анонс с кнопкой «Участвую», а в назначенное время бот
 * тегает записавшихся и автора. Каталог игр (название, картинка по ссылке, роль, канал) настраивает
 * руководство в /игры. Анонс уходит в канал игры, а если он не задан — туда, где вызвана команда.
 * Работает и в форумах: в канал-форум анонс уходит новой публикацией, в публикацию форума — сообщением в неё.
 *
 * «Завершить игру» (организатор или руководство) закрывает запись, а через FINISH_DELETE_AFTER бот удаляет
 * пост: публикацию форума целиком или сообщение анонса. Удаление делает планировщик, поэтому оно переживает
 * перезапуск. Кнопки обрабатываются слушателем по custom_id `game:<действие>:<id>`.
 */
import {
  COLORS,
  mskStrftime,
  mskIsoMinutes,
  parseDigits,
  parseIso,
  parseStart,
  pyStrip,
  sanitizeSingleLine,
  sliceChars,
} from "@shelby/core";
import {
  addGame,
  addGameEvent,
  addGameEventNotices,
  deleteGame,
  deleteGameEvent,
  finishedGameEvents,
  finishGameEvent,
  gameNoticeIds,
  getGame,
  getGameByName,
  getGameEvent,
  listGameParticipants,
  listGames,
  scheduledGameEvents,
  setGameEventMessage,
  setGameEventStart,
  setGameEventStatus,
  toggleGameParticipant,
  updateGame,
  type GameEventRow,
  type GameRow,
} from "@shelby/db";
import {
  baseEmbed,
  canModerate,
  discordErrorText,
  editMessage,
  fetchMessage,
  getGuildMember,
  infoEmbed,
  type Person,
  POSTABLE_TYPES,
  requires,
  resolveChannel,
  sendTo,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  DiscordAPIError,
  ForumChannel,
  MessageFlags,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  ThreadChannel,
  type AutocompleteInteraction,
  type User,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type Message,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { opt } from "../framework/commands";
import { showModal } from "../framework/modals";
import type { BotContext, Module } from "../framework/types";
import { attachView } from "../framework/views";

export const PREFIX = "game:";
/** Если бот был выключен дольше, старый анонс закрывается без тега. */
const LATE_LIMIT_MS = 3 * 3600 * 1000;
const PANEL_TIMEOUT = 900;
const FINISH_DELETE_AFTER_MS = 3 * 60 * 1000;
const STATUS_TEXT: Record<string, string | null> = {
  SCHEDULED: null,
  STARTED: "🟢 Игра началась",
  CANCELLED: "⛔ Игра отменена",
  FINISHED: "🏁 Игра завершена",
};
const STATUS_COLOR: Record<string, number> = {
  SCHEDULED: COLORS.info,
  STARTED: COLORS.success,
  CANCELLED: COLORS.error,
  FINISHED: COLORS.dark,
};

const parseDt = (iso: string): Date => parseIso(iso)!;
/** disnake.utils.format_dt. */
const formatDt = (date: Date, style: string) => `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;

export function validUrl(raw: string | null | undefined): string | null {
  const url = pyStrip(raw ?? "");
  return (url.startsWith("http://") || url.startsWith("https://")) && !url.includes(" ") ? url : null;
}

type EventView = Pick<
  GameEventRow,
  "id" | "status" | "startsAt" | "gameName" | "authorId" | "roleId" | "extra" | "finishedAt" | "imageUrl"
>;

export function eventEmbed(event: EventView, participants: string[]): EmbedBuilder {
  const color = STATUS_COLOR[event.status] ?? COLORS.dark;
  const start = parseDt(event.startsAt);
  const embed = baseEmbed(sliceChars(`🎮 ${event.gameName.toUpperCase()}`, 256), "", color);
  embed.addFields({
    name: "Время начала",
    value: `${formatDt(start, "F")} (${formatDt(start, "R")})`,
    inline: false,
  });
  embed.addFields({ name: "Организатор", value: `<@${event.authorId}>`, inline: true });
  if (event.roleId) embed.addFields({ name: "Роль", value: `<@&${event.roleId}>`, inline: true });
  if (event.extra)
    embed.addFields({ name: "Дополнительно", value: sliceChars(event.extra, 1024), inline: false });
  const lines = participants.map((uid, i) => `\`${i + 1}.\` <@${uid}>`);
  let value = lines.join("\n") || "Пока никто не записался.";
  if (Array.from(value).length > 1024) {
    const head = sliceChars(value, 1000);
    const cut = head.lastIndexOf("\n");
    value = (cut === -1 ? head : head.slice(0, cut)) + "\n…";
  }
  embed.addFields({ name: `Участники (${participants.length})`, value, inline: false });
  let status = STATUS_TEXT[event.status];
  if (status) {
    if (event.status === "FINISHED" && event.finishedAt) {
      const deleteAt = new Date(parseDt(event.finishedAt).getTime() + FINISH_DELETE_AFTER_MS);
      status += `\nПост удалится ${formatDt(deleteAt, "R")}.`;
    }
    embed.addFields({ name: "Статус", value: status, inline: false });
  }
  if (event.imageUrl) embed.setImage(event.imageUrl);
  return embed;
}

export function eventComponents(event: Pick<GameEventRow, "id" | "status">, count: number) {
  const eid = event.id;
  const finish = new ButtonBuilder()
    .setLabel("Завершить игру")
    .setEmoji("🏁")
    .setStyle(ButtonStyle.Danger)
    .setCustomId(`${PREFIX}finish:${eid}`);
  if (event.status === "STARTED") return [new ActionRowBuilder<ButtonBuilder>().addComponents(finish)];
  if (event.status !== "SCHEDULED") return [];
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel(`Участвую (${count})`)
        .setEmoji("✋")
        .setStyle(ButtonStyle.Success)
        .setCustomId(`${PREFIX}join:${eid}`),
      new ButtonBuilder()
        .setLabel("Отменить игру")
        .setStyle(ButtonStyle.Secondary)
        .setCustomId(`${PREFIX}cancel:${eid}`),
      finish,
    ),
  ];
}

/** Длинный список упоминаний — несколькими сообщениями до 1900 символов (_send_chunks). */
export function splitChunks(text: string): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    if (Array.from(current).length + Array.from(word).length + 1 > 1900) {
      chunks.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  chunks.push(current);
  return chunks;
}

type Sendable = { send(options: { content: string; allowedMentions: object }): Promise<Message> };

/** Отправляет текст частями. Возвращает ID отправленных сообщений; на первой ошибке Discord — останавливается. */
async function sendChunks(channel: Sendable, text: string): Promise<string[]> {
  const sent: string[] = [];
  for (const chunk of splitChunks(text)) {
    try {
      const message = await channel.send({ content: chunk, allowedMentions: { parse: ["users"] } });
      sent.push(message.id);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      break;
    }
  }
  return sent;
}

async function autocompleteGame(ctx: BotContext, interaction: AutocompleteInteraction): Promise<void> {
  const text = pyStrip(String(interaction.options.getFocused()).toLowerCase());
  const names = (await listGames(ctx.db))
    .filter((g) => g.enabled && g.name.toLowerCase().includes(text))
    .map((g) => sliceChars(g.name, 100))
    .slice(0, 25);
  await interaction.respond(names.map((name) => ({ name, value: name })));
}

/** Перерисовывает пост анонса по базе (участники, кнопки). Сайт просит после записи на игру (`refresh`). */
export async function renderGameEvent(
  ctx: BotContext,
  eventId: number,
  message: Message | null = null,
): Promise<void> {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null) return;
  const participants = await listGameParticipants(ctx.db, eventId);
  const target = message ?? (await fetchMessage(ctx.client, event.channelId, event.messageId));
  if (target !== null) {
    await editMessage(target, {
      embeds: [eventEmbed(event, participants)],
      components: eventComponents(event, participants.length),
      allowedMentions: { parse: [] },
    });
  }
}

// ---------- /игра ----------

async function announce(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const name = interaction.options.getString("игра", true);
  const startText = interaction.options.getString("время", true);
  const rawExtra = interaction.options.getString("дополнительно");
  const game = await getGameByName(ctx.db, pyStrip(name).toLowerCase());
  if (game === null) {
    const names =
      (await listGames(ctx.db))
        .filter((g) => g.enabled)
        .map((g) => `\`${g.name}\``)
        .join(", ") || "пока нет — их добавляют в `/игры`";
    await interaction.reply({
      content: `Игра не найдена. Доступные игры: ${names}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  const [startsAt, error] = parseStart(startText);
  if (error !== null) {
    await interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
    return;
  }

  if (!game.enabled) {
    await interaction.reply({ content: `Игра «${game.name}» выключена.`, flags: MessageFlags.Ephemeral });
    return;
  }
  const fallback = interaction.channel ?? (await ctx.client.channels.fetch(interaction.channelId));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const res = await publishGameEvent(ctx, game, interaction.user, startsAt, rawExtra, fallback);
  await interaction.editReply({ content: "error" in res ? res.error : `✅ Анонс опубликован: ${res.url}` });
}

type Actor = Person;

/**
 * Опубликовать анонс игры (из /игра и с сайта). Канал — канал игры, иначе `fallback` (где вызвана команда).
 * Возвращает ссылку на сообщение или текст ошибки.
 */
export async function publishGameEvent(
  ctx: BotContext,
  game: GameRow,
  author: User | string,
  startsAt: Date,
  rawExtra: string | null,
  fallback: unknown = null,
): Promise<{ url: string } | { error: string }> {
  const authorId = typeof author === "string" ? author : author.id;
  const target = (await resolveChannel(ctx.client, game.channelId)) ?? (fallback as { id: string } | null);
  if (!target) return { error: `У игры «${game.name}» не задан канал анонсов.` };
  const extra = rawExtra ? pyStrip(rawExtra) : null;
  const eventId = await addGameEvent(ctx.db, {
    game,
    authorId,
    channelId: target.id,
    startsAt: mskIsoMinutes(startsAt),
    extra,
  });
  const event = (await getGameEvent(ctx.db, eventId))!;
  let message: Message;
  try {
    message = await sendTo(
      target as Parameters<typeof sendTo>[0],
      `${game.name} — ${mskStrftime(startsAt, "%d.%m %H:%M")}`,
      {
        ...(game.roleId ? { content: `<@&${game.roleId}>` } : {}),
        embeds: [eventEmbed(event, [])],
        components: eventComponents(event, 0),
        allowedMentions: { parse: ["roles"] },
      },
    );
  } catch (err) {
    if (!(err instanceof DiscordAPIError)) throw err;
    await deleteGameEvent(ctx.db, eventId);
    return { error: `Не удалось опубликовать анонс в ${target.toString()}: ${discordErrorText(err)}` };
  }
  await setGameEventMessage(ctx.db, eventId, message.channelId, message.id);
  await ctx.logger.log("games", "game_announced", {
    user: author,
    message: `${game.name}, начало ${mskStrftime(startsAt, "%d.%m.%Y %H:%M")}`,
    jumpLink: message.url,
  });
  return { url: message.url };
}

/** Отменить запланированную игру: пост обновляется, записавшихся тегают. Текст ошибки или null. */
export async function cancelGameEvent(
  ctx: BotContext,
  eventId: number,
  actor: Actor,
  message: Message | null = null,
): Promise<string | null> {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null || event.status !== "SCHEDULED") return "Эта игра уже началась или отменена.";
  if (!(await setGameEventStatus(ctx.db, eventId, "CANCELLED"))) return "Эта игра уже началась или отменена.";
  await renderGameEvent(ctx, eventId, message);
  const participants = await listGameParticipants(ctx.db, eventId);
  const channel = message?.channel ?? (await resolveChannel(ctx.client, event.channelId));
  if (participants.length > 0 && channel) {
    const mentions = participants.map((uid) => `<@${uid}>`).join(" ");
    await sendChunks(channel as unknown as Sendable, `⛔ **${event.gameName}** отменена. ${mentions}`);
  }
  await ctx.logger.log("games", "game_cancelled", { actor, message: event.gameName });
  return null;
}

/** Завершить игру: запись закрывается, пост удаляется через FINISH_DELETE_AFTER. Текст ошибки или null. */
export async function finishGameEventBy(
  ctx: BotContext,
  eventId: number,
  actor: Actor,
  message: Message | null = null,
): Promise<string | null> {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null || !["SCHEDULED", "STARTED"].includes(event.status))
    return "Эта игра уже завершена или отменена.";
  if (!(await finishGameEvent(ctx.db, eventId))) return "Эта игра уже завершена или отменена.";
  await renderGameEvent(ctx, eventId, message);
  await ctx.logger.log("games", "game_finished", {
    actor,
    message: event.gameName,
    ...(message ? { jumpLink: message.url } : {}),
  });
  return null;
}

/** Перенести начало запланированной игры (с сайта). Текст ошибки или null. */
export async function rescheduleGameEvent(
  ctx: BotContext,
  eventId: number,
  startsAt: Date,
  actor: Actor,
): Promise<string | null> {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null || event.status !== "SCHEDULED")
    return "Перенести можно только игру, которая ещё не началась.";
  if (!(await setGameEventStart(ctx.db, eventId, mskIsoMinutes(startsAt))))
    return "Перенести можно только игру, которая ещё не началась.";
  await renderGameEvent(ctx, eventId);
  await ctx.logger.log("games", "game_rescheduled", {
    actor,
    message: `${event.gameName}: начало ${mskStrftime(startsAt, "%d.%m.%Y %H:%M")}`,
  });
  return null;
}

// ---------- кнопки ----------

async function canManage(ctx: BotContext, interaction: MessageComponentInteraction, event: GameEventRow) {
  return (
    interaction.user.id === event.authorId ||
    (await canModerate(await getGuildMember(interaction, ctx.config.serverId), ctx.env))
  );
}

const ephemeral = (interaction: MessageComponentInteraction, content: string) =>
  interaction.reply({ content, flags: MessageFlags.Ephemeral });

async function onJoin(ctx: BotContext, interaction: MessageComponentInteraction, eventId: number) {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null || event.status !== "SCHEDULED") {
    await ephemeral(interaction, "Запись на эту игру закрыта.");
    return;
  }
  await interaction.deferUpdate();
  const joined = await toggleGameParticipant(ctx.db, eventId, interaction.user.id);
  await renderGameEvent(ctx, eventId, interaction.message);
  const text = joined ? "✅ Ты записан. Бот тегнет тебя, когда игра начнётся." : "Запись снята.";
  await interaction.followUp({ content: text, flags: MessageFlags.Ephemeral });
}

async function onCancel(ctx: BotContext, interaction: MessageComponentInteraction, eventId: number) {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null || event.status !== "SCHEDULED") {
    await ephemeral(interaction, "Эта игра уже началась или отменена.");
    return;
  }
  if (!(await canManage(ctx, interaction, event))) {
    await ephemeral(interaction, "Отменить игру может только организатор или руководство.");
    return;
  }
  await interaction.deferUpdate();
  await cancelGameEvent(ctx, eventId, interaction.user, interaction.message);
}

async function onFinish(ctx: BotContext, interaction: MessageComponentInteraction, eventId: number) {
  const event = await getGameEvent(ctx.db, eventId);
  if (event === null || !["SCHEDULED", "STARTED"].includes(event.status)) {
    await ephemeral(interaction, "Эта игра уже завершена или отменена.");
    return;
  }
  if (!(await canManage(ctx, interaction, event))) {
    await ephemeral(interaction, "Завершить игру может только организатор или руководство.");
    return;
  }
  await interaction.deferUpdate();
  if (await finishGameEventBy(ctx, eventId, interaction.user, interaction.message)) return;
  const minutes = Math.floor(FINISH_DELETE_AFTER_MS / 60_000);
  await interaction.followUp({
    content: `🏁 Игра завершена. Пост удалится через ${minutes} мин.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function onGameButton(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const customId = interaction.customId ?? "";
  if (!customId.startsWith(PREFIX)) return;
  const rest = customId.slice(PREFIX.length);
  const colon = rest.indexOf(":");
  const action = colon === -1 ? rest : rest.slice(0, colon);
  const eventId = colon === -1 ? null : parseDigits(rest.slice(colon + 1));
  if (eventId === null) return;
  try {
    if (action === "join") await onJoin(ctx, interaction, eventId);
    else if (action === "cancel") await onCancel(ctx, interaction, eventId);
    else if (action === "finish") await onFinish(ctx, interaction, eventId);
  } catch (error) {
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Игры: ${customId}`,
    });
    // followup.send без ответа на interaction в disnake падает с HTTPException и глушится.
    if (!interaction.replied && !interaction.deferred) return;
    try {
      await interaction.followUp({
        content: "Ошибка при обработке. Подробности в логе ошибок.",
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

// ---------- тег в назначенное время и удаление завершённых ----------

const isNotFound = (error: unknown) => error instanceof DiscordAPIError && error.status === 404;

/**
 * Удаляет анонс: публикацию форума целиком, если анонс её открывает, иначе сообщение анонса
 * и сообщения «начинается!».
 */
async function deletePost(ctx: BotContext, event: GameEventRow): Promise<void> {
  const channel = await resolveChannel(ctx.client, event.channelId);
  if (channel === null || !event.messageId) return;
  if (
    channel instanceof ThreadChannel &&
    channel.parent instanceof ForumChannel &&
    channel.id === event.messageId
  ) {
    try {
      await channel.delete(`Игра «${event.gameName}» завершена`);
    } catch (error) {
      if (!isNotFound(error)) throw error; // публикацию уже удалили руками
    }
    return;
  }
  if (channel instanceof ThreadChannel && channel.archived && !channel.locked) {
    try {
      await channel.setArchived(false);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }
  if (!("messages" in channel)) throw new Error(`Канал ${channel.id} не принимает сообщения`);
  for (const messageId of [event.messageId, ...gameNoticeIds(event.noticeIds)]) {
    try {
      await channel.messages.delete(messageId);
    } catch (error) {
      if (!isNotFound(error)) throw error; // сообщение уже удалили руками
    }
  }
}

async function startEvent(ctx: BotContext, event: GameEventRow, late: boolean): Promise<void> {
  await renderGameEvent(ctx, event.id);
  if (late) return;
  const participants = await listGameParticipants(ctx.db, event.id);
  const channel = await resolveChannel(ctx.client, event.channelId);
  if (channel === null) return;
  const users = [event.authorId, ...participants.filter((uid) => uid !== event.authorId)];
  const mentions = users.map((uid) => `<@${uid}>`).join(" ");
  let message = `🎮 **${event.gameName.toUpperCase()}** начинается! ${mentions}`;
  if (participants.length === 0) message += "\nНикто не записался.";
  const sent = await sendChunks(channel as unknown as Sendable, message);
  await addGameEventNotices(ctx.db, event.id, sent);
}

async function scheduler(ctx: BotContext): Promise<void> {
  const now = Date.now();
  for (const event of await finishedGameEvents(ctx.db)) {
    if (!event.finishedAt || parseDt(event.finishedAt).getTime() + FINISH_DELETE_AFTER_MS > now) continue;
    if (!(await setGameEventStatus(ctx.db, event.id, "DELETED", "FINISHED"))) continue;
    try {
      await deletePost(ctx, event);
      await ctx.logger.log("games", "game_post_deleted", { message: event.gameName });
    } catch (error) {
      await ctx.logger.logException("event_error", error, { message: `Удаление поста игры #${event.id}` });
    }
  }
  for (const event of await scheduledGameEvents(ctx.db)) {
    const start = parseDt(event.startsAt).getTime();
    if (start > now) continue;
    if (!(await setGameEventStatus(ctx.db, event.id, "STARTED"))) continue; // уже обработал другой проход
    try {
      await startEvent(ctx, event, now - start > LATE_LIMIT_MS);
    } catch (error) {
      await ctx.logger.logException("event_error", error, { message: `Старт игры #${event.id}` });
    }
  }
}

// ---------- /игры: каталог ----------

class GamesPanel {
  gameId: number | null = null;
  confirmDelete = false;

  constructor(
    private readonly ctx: BotContext,
    private readonly origin: ChatInputCommandInteraction,
  ) {}

  async build(): Promise<{ embeds: EmbedBuilder[]; components: ActionRowBuilder<never>[] }> {
    const games = await listGames(this.ctx.db);
    const game = games.find((g) => g.id === this.gameId) ?? null;
    if (game === null) this.gameId = null;

    const lines = games.map(
      (g) =>
        `**${g.name}**${g.enabled ? "" : " (выключена на сайте)"} — роль ${g.roleId ? `<@&${g.roleId}>` : "нет"}, ` +
        `канал ${g.channelId ? `<#${g.channelId}>` : "где вызвана команда"}`,
    );
    const embed = infoEmbed(
      "Игры",
      "Игры для `/игра <игра> <время>`. У каждой игры картинка (ссылкой), роль, которую бот тегает " +
        "в анонсе, и канал для анонсов (можно форум или публикацию форума). Канал задаётся только здесь: " +
        "без него анонс уходит туда, где вызвана команда.\n\n" +
        (sliceChars(lines.join("\n"), 3500) || "Игр пока нет."),
    );
    const components: ActionRowBuilder<never>[] = [];
    if (games.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId("games:pick")
        .setPlaceholder("Выбрать игру")
        .addOptions(
          games.slice(0, 25).map((g) => ({
            label: sliceChars(g.name, 100),
            value: String(g.id),
            default: g.id === this.gameId,
          })),
        );
      components.push(new ActionRowBuilder().addComponents(select) as never);
    }

    const buttons: [string, string, ButtonStyle][] = [["games:add", "Добавить игру", ButtonStyle.Success]];
    if (game !== null) {
      embed.addFields({
        name: `Выбрана: ${game.name}`,
        value: sliceChars(`Картинка: ${game.imageUrl || "нет"}`, 1024),
        inline: false,
      });
      if (game.imageUrl) embed.setImage(game.imageUrl);
      buttons.push(
        ["games:edit", "Название и картинка", ButtonStyle.Primary],
        ["games:clear_role", "Без роли", ButtonStyle.Secondary],
        ["games:clear_channel", "Канал: где вызвана", ButtonStyle.Secondary],
        ["games:delete", this.confirmDelete ? "Точно удалить?" : "Удалить", ButtonStyle.Danger],
      );
      components.push(
        new ActionRowBuilder().addComponents(
          new RoleSelectMenuBuilder()
            .setCustomId("games:role")
            .setPlaceholder(sliceChars(`Роль игры ${game.name}`, 150)),
        ) as never,
        new ActionRowBuilder().addComponents(
          new ChannelSelectMenuBuilder()
            .setCustomId("games:channel")
            .setPlaceholder("Канал для анонсов")
            .setChannelTypes(...POSTABLE_TYPES),
        ) as never,
      );
    }
    components.push(
      new ActionRowBuilder().addComponents(
        buttons.map(([customId, label, style]) =>
          new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style),
        ),
      ) as never,
    );
    return { embeds: [embed], components };
  }

  async rerender(
    interaction: MessageComponentInteraction | ModalSubmitInteraction,
    note: string | null = null,
  ) {
    const payload = { content: note ?? "", ...(await this.build()) };
    if (interaction.replied || interaction.deferred) await interaction.editReply(payload);
    else if (interaction.isModalSubmit())
      await (interaction.isFromMessage() ? interaction.update(payload) : interaction.reply(payload));
    else await interaction.update(payload);
  }

  private log(actor: MessageComponentInteraction["user"], text: string) {
    return this.ctx.logger.log("games", "game_settings", { actor, message: text });
  }

  private gameModal(interaction: MessageComponentInteraction, game: GameRow | null) {
    return showModal(this.ctx, interaction, {
      owner: "GameModal",
      title: game === null ? "Новая игра" : sliceChars(`Игра ${game.name}`, 45),
      fields: [
        { customId: "name", label: "Название", maxLength: 100, value: game?.name },
        {
          customId: "image",
          label: "Ссылка на картинку (необязательно)",
          maxLength: 1000,
          required: false,
          placeholder: "https://...",
          value: game ? game.imageUrl || undefined : undefined,
        },
      ],
      onSubmit: async (submitted) => {
        const name = sanitizeSingleLine(submitted.fields.getTextInputValue("name"), 100);
        const rawImage = pyStrip(submitted.fields.getTextInputValue("image") ?? "");
        const image = validUrl(rawImage);
        if (!name) {
          await submitted.reply({ content: "Название не может быть пустым.", flags: MessageFlags.Ephemeral });
          return;
        }
        if (rawImage && image === null) {
          await submitted.reply({
            content: "Картинка — ссылка, начинается с https://",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const clash = await getGameByName(this.ctx.db, pyStrip(name).toLowerCase());
        if (clash && (game === null || clash.id !== game.id)) {
          await submitted.reply({ content: `Игра «${name}» уже есть.`, flags: MessageFlags.Ephemeral });
          return;
        }
        let note: string;
        if (game === null) {
          this.gameId = await addGame(this.ctx.db, name, image);
          note = `✅ Игра «${name}» добавлена. Выбери ей роль и, если нужно, канал.`;
        } else {
          await updateGame(this.ctx.db, game.id, { name, imageUrl: image });
          note = "✅ Игра сохранена.";
        }
        await this.log(submitted.user, `Игра «${name}», картинка ${image || "нет"}`);
        await this.rerender(submitted, note);
      },
    });
  }

  handlers(): Record<string, (i: MessageComponentInteraction) => Promise<void>> {
    const guard =
      (fn: (i: MessageComponentInteraction) => Promise<void>) =>
      async (i: MessageComponentInteraction): Promise<void> => {
        if (i.user.id !== this.origin.user.id) {
          await i.reply({
            content: "Это не твоя панель: открой свою `/игры`.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await fn(i);
      };
    const values = (i: MessageComponentInteraction) => (i as unknown as { values: string[] }).values;
    return {
      "games:pick": guard(async (i) => {
        this.gameId = Number(values(i)[0]);
        this.confirmDelete = false;
        await this.rerender(i);
      }),
      "games:add": guard((i) => this.gameModal(i, null)),
      "games:edit": guard(async (i) => this.gameModal(i, await getGame(this.ctx.db, this.gameId!))),
      "games:role": guard(async (i) => {
        const guild = i.guild!;
        const role = guild.roles.cache.get(values(i)[0]!);
        if (!role || role.id === guild.id) {
          await this.rerender(i, "❌ Эту роль выбрать нельзя.");
          return;
        }
        let note: string | null = null;
        if (!role.mentionable && !guild.members.me!.permissions.has("MentionEveryone")) {
          note = `⚠️ ${role.toString()} нельзя упоминать: включи «Позволить упоминать роль» или дай боту право упоминать всех.`;
        }
        await updateGame(this.ctx.db, this.gameId!, { roleId: role.id });
        await this.log(i.user, `Игра #${this.gameId}: роль ${role.toString()}`);
        await this.rerender(i, note ?? `✅ Роль игры: ${role.toString()}`);
      }),
      "games:clear_role": guard(async (i) => {
        await updateGame(this.ctx.db, this.gameId!, { roleId: null });
        await this.rerender(i, "✅ Роль убрана.");
      }),
      "games:channel": guard(async (i) => {
        const channelId = values(i)[0]!;
        await updateGame(this.ctx.db, this.gameId!, { channelId });
        await this.log(i.user, `Игра #${this.gameId}: канал <#${channelId}>`);
        await this.rerender(i, `✅ Анонсы этой игры — в <#${channelId}>.`);
      }),
      "games:clear_channel": guard(async (i) => {
        await updateGame(this.ctx.db, this.gameId!, { channelId: null });
        await this.rerender(i, "✅ Анонс публикуется там, где вызвана команда.");
      }),
      "games:delete": guard(async (i) => {
        if (!this.confirmDelete) {
          this.confirmDelete = true;
          await this.rerender(i, "Нажми «Точно удалить?» ещё раз. Уже опубликованные анонсы останутся.");
          return;
        }
        const game = (await getGame(this.ctx.db, this.gameId!))!;
        await deleteGame(this.ctx.db, this.gameId!);
        await this.log(i.user, `Игра «${game.name}» удалена`);
        this.gameId = null;
        this.confirmDelete = false;
        await this.rerender(i, "✅ Игра удалена.");
      }),
    };
  }
}

export const gamesModule: Module = {
  name: "games",
  commands: [
    {
      name: "игра",
      description: "Анонс игры: панель с записью и тег участников в назначенное время",
      options: [
        opt.string("игра", "Какая игра", { required: true, autocomplete: true }),
        opt.string("время", "Время начала по Москве: 17:00 или 18.11 17:00", { required: true }),
        opt.string("дополнительно", "Ссылки на паки, моды и т. п.", { max_length: 1000 }),
      ],
      autocomplete: { игра: autocompleteGame },
      run: announce,
    },
    {
      name: "игры",
      description: "Настройки игр для /игра: название, картинка, роль, канал",
      checks: [requires(canModerate, "Настраивать игры может только руководство.")],
      run: async (ctx, interaction) => {
        const panel = new GamesPanel(ctx, interaction);
        await interaction.reply({ ...(await panel.build()), flags: MessageFlags.Ephemeral });
        const message = await interaction.fetchReply();
        attachView(ctx, message, {
          owner: "GamesPanel",
          timeoutSeconds: PANEL_TIMEOUT,
          errorReply: "Ошибка в панели игр. Подробности в логе ошибок.",
          handlers: panel.handlers(),
          onTimeout: async () => {
            try {
              await interaction.editReply({ content: "Панель закрыта по таймауту.", components: [] });
            } catch {
              // сообщение уже удалено или токен истёк
            }
          },
        });
      },
    },
  ],
  components: [
    {
      kind: "button",
      run: (ctx, raw) => onGameButton(ctx, raw as MessageComponentInteraction),
    },
  ],
  loops: [{ cog: "Games", name: "scheduler", intervalMs: 20_000, run: scheduler }],
};
