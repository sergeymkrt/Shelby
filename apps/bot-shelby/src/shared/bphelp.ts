/**
 * Помощь с заданиями боевого пропуска: общее для modules/bphelp.ts и раздела «Помощь с БП» в /настройки
 * (utils/bphelp.py старого бота). Теги «Открыто» и «Закрыто» бот создаёт сам.
 *
 * Человек коротко пишет, с чем помочь («Нужна помощь на арене»), бот публикует заявку с тегом семейной роли,
 * и откликнувшиеся приходят в игру и помогают выполнить задание (не объясняют, как его делать).
 */
import { COLORS, sliceChars } from "@shelby/core";
import type { BpTicketRow } from "@shelby/db";
import { baseEmbed, infoEmbed } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelFlags,
  DiscordAPIError,
  type EmbedBuilder,
  type ForumChannel,
  type ThreadChannel,
} from "discord.js";

export const PREFIX = "bphelp:";
export const NEW_ID = "bphelp:new";
export const FORM_ID = "bphelp:form";
export const PANEL_TITLE = "🆘 Помощь с заданиями БП";

export const TAG_OPEN = "Открыто";
export const TAG_CLOSED = "Закрыто";
export const TAGS: Record<string, string> = { [TAG_OPEN]: "🟢", [TAG_CLOSED]: "✅" };

/** Во сколько по МСК удаляются заявки (RESET_TIME). */
export const RESET_HOUR = 7;
export const RESET_LABEL = "07:00";

export const TITLE_MAX = 90;
const STATUS_TEXT: Record<string, string> = { OPEN: "🟢 Открыто: ждёт помощи", CLOSED: "✅ Закрыто" };
export const goText = (helper: string, author: string) => `🙋 ${helper} идёт помогать ${author}!`;

const MSK_OFFSET_MS = 3 * 3600 * 1000;

export function panelPayload() {
  const embed = infoEmbed(
    PANEL_TITLE,
    "Нужно, чтобы с заданием боевого пропуска помогли в игре? Нажми кнопку ниже и коротко напиши, " +
      "с чем помочь, например: «Нужна помощь на арене».\n\n" +
      "Бот отметит семью. Кто свободен — нажмёт «🙋 Иду помогать» и придёт к тебе в игре.\n" +
      "Когда задание выполнено, нажми «✅ Закрыто».\n\n" +
      `Каждый день в ${RESET_LABEL} по МСК все заявки удаляются.`,
  );
  const button = new ButtonBuilder()
    .setLabel("Нужна помощь с БП")
    .setEmoji("🆘")
    .setStyle(ButtonStyle.Success)
    .setCustomId(NEW_ID);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] };
}

type TicketView = Pick<BpTicketRow, "id" | "title" | "description" | "authorId" | "status" | "closedBy">;

export function ticketEmbed(row: TicketView, imageUrl: string | null = null): EmbedBuilder {
  const closed = row.status === "CLOSED";
  // description — только у старых заявок: в новой форме есть одно поле «С чем помочь».
  const text =
    row.description ||
    (closed
      ? "Задание выполнено."
      : `Кто свободен — нажми «🙋 Иду помогать» и приходи к <@${row.authorId}>.`);
  const embed = baseEmbed(
    sliceChars(`🆘 ${row.title}`, 256),
    sliceChars(text, 4000),
    closed ? COLORS.dark : COLORS.success,
  );
  embed.addFields(
    { name: "Автор", value: `<@${row.authorId}>`, inline: true },
    { name: "Статус", value: STATUS_TEXT[row.status]!, inline: true },
  );
  if (closed && row.closedBy) embed.addFields({ name: "Закрыл", value: `<@${row.closedBy}>`, inline: true });
  if (imageUrl) embed.setImage(imageUrl);
  embed.setFooter({ text: `Заявка #${row.id} · удалится в ${RESET_LABEL} МСК` });
  return embed;
}

export function ticketComponents(row: Pick<BpTicketRow, "id" | "status">) {
  if (row.status !== "OPEN") return [];
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Иду помогать")
        .setEmoji("🙋")
        .setStyle(ButtonStyle.Success)
        .setCustomId(`${PREFIX}go:${row.id}`),
      new ButtonBuilder()
        .setLabel("Закрыто")
        .setEmoji("✅")
        .setStyle(ButtonStyle.Secondary)
        .setCustomId(`${PREFIX}close:${row.id}`),
    ),
  ];
}

/**
 * Последний момент сброса (RESET_TIME по Москве) не позже now: сброс удаляет всё, что создано раньше.
 * До 07:00 это 07:00 вчерашнего дня.
 */
export function resetCutoff(now: Date): Date {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS);
  const cutoff =
    Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate(), RESET_HOUR) - MSK_OFFSET_MS;
  return new Date(now.getTime() >= cutoff ? cutoff : cutoff - 24 * 3600 * 1000);
}

/**
 * Публикация-заявка: создана ботом, называется «🆘 …» и это не панель. Так сброс в 07:00
 * не тронет чужие публикации, даже если в настройках по ошибке выбран не тот форум.
 */
export function isTicketThread(
  thread: { id: string; ownerId: string | null; name: string },
  botId: string,
  panelId: string | null,
): boolean {
  if (panelId && thread.id === panelId) return false;
  return thread.ownerId === botId && thread.name.startsWith("🆘") && thread.name !== PANEL_TITLE;
}

/**
 * Публикует панель в форуме, закрепляет и закрывает её для сообщений, удаляет старую панель
 * (publish_panel). Возвращает ветку панели.
 */
export async function publishPanel(forum: ForumChannel, oldPanelId: string | null): Promise<ThreadChannel> {
  let thread = await forum.threads.create({ name: PANEL_TITLE, message: panelPayload() });
  // Старую панель удаляем до закрепа новой: в форуме закреплена может быть только одна публикация.
  if (oldPanelId && oldPanelId !== thread.id) {
    try {
      const old =
        forum.guild.channels.cache.get(oldPanelId) ?? (await forum.guild.channels.fetch(oldPanelId));
      await old?.delete("Панель помощи с БП опубликована заново");
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }
  try {
    thread = await thread.edit({ flags: [ChannelFlags.Pinned], locked: true });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error; // нет права «Управлять ветками»: панель работает и без закрепа
  }
  return thread;
}
