/**
 * Модуль messagelog: удаление и изменение сообщений с содержанием (cogs/messagelog.py, категория «Сообщения»).
 * Содержание удалённого сообщения известно, только если бот видел его после запуска (кэш сообщений).
 * Сообщения ботов не логируются. Нужен Message Content Intent.
 */
import {
  AuditLogEvent,
  Events,
  type Collection,
  type GatewayDispatchPayload,
  type Message,
  type PartialMessage,
  type ReadonlyCollection,
  type Snowflake,
} from "discord.js";
import { charLength, sliceChars } from "@shelby/core";
import { on, type BotContext, type Module } from "../framework/types";
import { findRecentActor, type AuditEntry } from "../shared/auditLog";
import { filteredMessageIds } from "../shared/wordfilter";

/** Поле эмбеда вмещает 1024 символа, запас под ```. Длиннее — полный текст уходит файлом. */
const FIELD_LIMIT = 1000;
const NOT_CACHED = "*нет в кэше бота: сообщение отправлено до запуска бота или слишком давно*";
const SELF_DELETED = "сам автор (или не найдено в журнале аудита)";

function cutText(text: string, limit: number): string {
  return charLength(text) <= limit ? text : `${sliceChars(text, limit - 1)}…`;
}

/** Текст сообщения блоком кода: его легко читать, разметка и упоминания автора не срабатывают. */
export function quote(text: string | null, limit = FIELD_LIMIT): string {
  if (text === null) return NOT_CACHED;
  if (!text) return "*без текста*";
  // ``` внутри текста закрыл бы блок раньше времени: разбиваем невидимым пробелом.
  const safe = cutText(text, limit).replaceAll("```", "`​``");
  return `\`\`\`\n${safe}\n\`\`\``;
}

function attachments(message: Message): string | null {
  if (message.attachments.size === 0) return null;
  const text = [...message.attachments.values()].map((a) => `[${a.name}](${a.url})`).join("\n");
  return sliceChars(text, 1000);
}

function stamp(date: Date, style: string): string {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}

/** «%d.%m %H:%M» по created_at — в UTC, как у disnake. */
function utcShort(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function extraChannelId(entry: AuditEntry): string | null {
  return (entry.extra as { channel?: { id?: string } } | null)?.channel?.id ?? null;
}

async function onDelete(ctx: BotContext, message: Message | PartialMessage): Promise<void> {
  if (message.guildId !== ctx.config.serverId) return;
  if (filteredMessageIds.delete(message.id)) return; // удалил фильтр слов, запись уже в логе модерации
  const channel = `<#${message.channelId}>`;

  if (message.partial) {
    await ctx.logger.log("messages", "message_deleted", {
      fields: [
        ["Канал", channel, true],
        ["Сообщение", NOT_CACHED],
      ],
      metadata: { "ID сообщения": message.id },
    });
    return;
  }
  if (message.author.bot) return;

  const guild = ctx.client.guilds.cache.get(ctx.config.serverId) ?? null;
  const actor = await findRecentActor(
    guild,
    AuditLogEvent.MessageDelete,
    (entry) => entry.targetId === message.author.id && extraChannelId(entry) === message.channelId,
  );
  const content = message.content ?? "";
  const tooLong = charLength(content) > FIELD_LIMIT;
  await ctx.logger.log("messages", "message_deleted", {
    user: message.author,
    actor,
    labels: { user: "Автор", actor: "Удалил" },
    fields: [
      ["Удалил", actor ? null : SELF_DELETED, true],
      ["Канал", channel, true],
      ["Сообщение", quote(content)],
      ["Вложения", attachments(message)],
    ],
    metadata: {
      отправлено: stamp(message.createdAt, "f"),
      эмбедов: message.embeds.length || null,
      "полный текст": tooLong ? "в файле message.txt" : null,
      "ID сообщения": message.id,
    },
    files: tooLong ? [["message.txt", content]] : undefined,
  });
}

async function onBulkDelete(
  ctx: BotContext,
  messages:
    ReadonlyCollection<Snowflake, Message | PartialMessage> | Collection<Snowflake, Message | PartialMessage>,
  channelId: string,
  guildId: string | null,
): Promise<void> {
  if (guildId !== ctx.config.serverId) return;
  const cached = [...messages.values()]
    .filter((m): m is Message => !m.partial && !m.author.bot)
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = cached.map(
    (m) =>
      `[${utcShort(m.createdAt)}] ${m.author.tag} (${m.author.id}): ${m.content}` +
      (m.attachments.size > 0
        ? ` [вложения: ${[...m.attachments.values()].map((a) => a.url).join(", ")}]`
        : ""),
  );
  const guild = ctx.client.guilds.cache.get(ctx.config.serverId) ?? null;
  const actor = await findRecentActor(
    guild,
    AuditLogEvent.MessageBulkDelete,
    (entry) => entry.targetId === channelId,
  );
  await ctx.logger.log("messages", "messages_bulk_deleted", {
    actor,
    labels: { actor: "Удалил" },
    fields: [
      ["Канал", `<#${channelId}>`, true],
      ["Удалено", String(messages.size), true],
      ["С известным текстом", cached.length > 0 ? `${cached.length} (в файле messages.txt)` : "0", true],
    ],
    files: lines.length > 0 ? [["messages.txt", lines.join("\n")]] : undefined,
  });
}

interface EditSnapshot {
  content: string;
  author: Message["author"];
  createdAt: Date;
}

/** Сырое MESSAGE_UPDATE (on_raw_message_edit): «до» берём из кэша в момент события, пока discord.js его не обновил. */
async function onRawEdit(
  ctx: BotContext,
  data: Record<string, unknown>,
  before: EditSnapshot | null,
): Promise<void> {
  const guildId = data.guild_id as string | undefined;
  if (guildId !== ctx.config.serverId) return;
  if (!("content" in data)) return; // Discord дописал эмбед ссылки, текст не менялся
  const author = (data.author ?? {}) as { id?: string; bot?: boolean };
  if (author.bot) return;
  const after = (data.content as string | null) || "";
  if (before !== null && before.content === after) return;

  const beforeText = before?.content ?? null;
  const tooLong = charLength(beforeText ?? "") > FIELD_LIMIT || charLength(after) > FIELD_LIMIT;
  const channelId = data.channel_id as string;
  const messageId = data.id as string;
  await ctx.logger.log("messages", "message_edited", {
    user: before?.author ?? author.id ?? null,
    labels: { user: "Автор" },
    fields: [
      ["Канал", `<#${channelId}>`, true],
      ["Было", quote(beforeText)],
      ["Стало", quote(after)],
    ],
    metadata: {
      отправлено: before ? stamp(before.createdAt, "f") : null,
      "полный текст": tooLong ? "в файлах before.txt и after.txt" : null,
      "ID сообщения": messageId,
    },
    jumpLink: `https://discord.com/channels/${guildId}/${channelId}/${messageId}`,
    files: tooLong
      ? [
          ["before.txt", beforeText ?? ""],
          ["after.txt", after],
        ]
      : undefined,
  });
}

export const messagelogModule: Module = {
  name: "messagelog",
  events: [
    on(Events.MessageDelete, "on_raw_message_delete", (ctx, message: Message | PartialMessage) =>
      onDelete(ctx, message),
    ),
    on(Events.MessageBulkDelete, "on_raw_bulk_message_delete", (ctx, messages, channel) =>
      onBulkDelete(ctx, messages, channel.id, channel.guildId),
    ),
    on(Events.Raw, "on_raw_message_edit", (ctx, packet: GatewayDispatchPayload) => {
      if (packet.t !== "MESSAGE_UPDATE") return Promise.resolve();
      const data = packet.d as unknown as Record<string, unknown>;
      // Снимок «до» — синхронно, прямо сейчас: discord.js обновит сообщение в кэше сразу после raw.
      const channel = ctx.client.channels.cache.get(data.channel_id as string);
      const cached =
        channel && "messages" in channel ? channel.messages.cache.get(data.id as string) : undefined;
      const before =
        cached && !cached.partial
          ? { content: cached.content, author: cached.author, createdAt: cached.createdAt }
          : null;
      return onRawEdit(ctx, data, before);
    }),
  ],
};
