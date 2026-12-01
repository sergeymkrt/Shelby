/** Сообщения из JSON (формат Discohook) — в аргументы для отправки (build_messages старого бота). */
import { toPlain, type StoredMessage } from "@shelby/core";
import type { APIEmbed, EmbedBuilder } from "discord.js";
import { embedFromDict } from "./embeds";

export interface BuiltMessage {
  content: string | null;
  embeds: EmbedBuilder[];
}

export function buildMessages(messages: StoredMessage[]): BuiltMessage[] {
  return messages.map((message) => ({
    content: message.content || null,
    embeds: (message.embeds ?? []).map((embed) => embedFromDict(toPlain(embed) as APIEmbed)),
  }));
}
