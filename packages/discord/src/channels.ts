/** Публикация в канал, форум или публикацию форума (utils/channels.py старого бота). */
import {
  ChannelType,
  ForumChannel,
  ThreadChannel,
  type Client,
  type Message,
  type MessageCreateOptions,
  type MessageEditOptions,
} from "discord.js";

/** Куда можно публиковать панели и анонсы: обычные каналы, новости, форумы и их публикации. */
export const POSTABLE_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.PublicThread,
] as const;

type Postable = ForumChannel | { send(options: MessageCreateOptions): Promise<Message> };

/**
 * Отправляет сообщение. В форум — новой публикацией с названием threadName,
 * в публикацию форума (ветку) или обычный канал — обычным сообщением.
 */
export async function sendTo(
  channel: Postable,
  threadName: string,
  options: MessageCreateOptions,
): Promise<Message> {
  if (channel instanceof ForumChannel) {
    const name = Array.from(threadName).slice(0, 100).join("") || "Публикация";
    const thread = await channel.threads.create({ name, message: options });
    const starter = await thread.fetchStarterMessage();
    if (!starter) throw new Error("Discord не вернул первое сообщение публикации");
    return starter;
  }
  return channel.send(options);
}

/** Канал или ветка по ID: из кэша, иначе запросом (архивные публикации форума в кэше не лежат). */
export async function resolveChannel(client: Client, channelId: string | null | undefined) {
  if (!channelId) return null;
  const cached = client.channels.cache.get(channelId);
  if (cached) return cached;
  try {
    return await client.channels.fetch(channelId);
  } catch {
    return null;
  }
}

/** Правка сообщения. Сообщения в архивной ветке Discord не правит: ветку сначала разархивируем. */
export async function editMessage(message: Message, options: MessageEditOptions): Promise<void> {
  const channel = message.channel;
  if (channel instanceof ThreadChannel && channel.archived && !channel.locked) {
    try {
      await channel.setArchived(false);
    } catch {
      // не получилось — пробуем править как есть
    }
  }
  await message.edit(options);
}

export async function fetchMessage(
  client: Client,
  channelId: string | null | undefined,
  messageId: string | null | undefined,
): Promise<Message | null> {
  const channel = await resolveChannel(client, channelId);
  if (!channel || !messageId || !("messages" in channel)) return null;
  try {
    return await channel.messages.fetch(messageId);
  } catch {
    return null;
  }
}
