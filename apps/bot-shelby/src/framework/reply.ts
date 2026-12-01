/** Ответы на interaction как в disnake: send() сам выбирает ответ или followup. */
import {
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  type ChatInputCommandInteraction,
  type InteractionReplyOptions,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";

export type RepliableInteraction =
  ChatInputCommandInteraction | MessageComponentInteraction | ModalSubmitInteraction;

export type SendOptions = Omit<InteractionReplyOptions, "flags"> & { ephemeral?: boolean };

function toReply({ ephemeral, ...rest }: SendOptions): InteractionReplyOptions {
  return ephemeral ? { ...rest, flags: MessageFlags.Ephemeral } : rest;
}

/** ctx.send(...) из disnake: ответ на interaction или followup, если ответ уже был. */
export async function send(interaction: RepliableInteraction, options: SendOptions | string): Promise<void> {
  const value = typeof options === "string" ? { content: options } : options;
  if (interaction.replied || interaction.deferred) await interaction.followUp(toReply(value));
  else await interaction.reply(toReply(value));
}

/** Эфемерный ответ, который работает и до, и после defer (utils.ui.reply). */
export async function reply(
  interaction: RepliableInteraction,
  content: string,
  extra: SendOptions = {},
): Promise<void> {
  if (interaction.replied || interaction.deferred) await interaction.editReply({ content, ...extra });
  else await interaction.reply(toReply({ content, ephemeral: true, ...extra }));
}

/** Interaction уже не ответить (истекли 3 секунды или ответ уже дан): ошибку глушим, она уже в логе. */
export function isDeadInteraction(error: unknown): boolean {
  return (
    error instanceof DiscordAPIError &&
    (error.code === RESTJSONErrorCodes.UnknownInteraction ||
      error.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged)
  );
}

/** Эфемерный ответ, который не бросает: для текстов ошибок (_safe_reply старого бота). */
export async function safeReply(interaction: RepliableInteraction, text: string): Promise<void> {
  try {
    await send(interaction, { content: text, ephemeral: true });
  } catch {
    // HTTPException / InteractionTimedOut — ответить уже нельзя
  }
}
