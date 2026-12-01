/** Обработка ошибок, как BaseView/BaseModal (utils/ui.py) и on_error (bot.py) старого бота. */
import type {
  ChatInputCommandInteraction,
  MessageComponentInteraction,
  ModalSubmitInteraction,
} from "discord.js";
import { send } from "./reply";
import type { BotContext } from "./types";

/** Ошибка в кнопке или форме: лог «view_error» и короткий эфемерный ответ (_report). */
export async function reportComponentError(
  ctx: BotContext,
  interaction: MessageComponentInteraction | ModalSubmitInteraction | ChatInputCommandInteraction,
  error: unknown,
  where: string,
  replyText: string,
): Promise<void> {
  await ctx.logger.logException("view_error", error, { user: interaction.user, message: where });
  try {
    await send(interaction, { content: replyText, ephemeral: true });
  } catch {
    // HTTPException: ответить уже нельзя
  }
}

/** Необработанная ошибка в событии: «Событие on_member_join» в категорию errors (on_error). */
export async function reportEventError(ctx: BotContext, eventName: string, error: unknown): Promise<void> {
  await ctx.logger.logException("event_error", error, { message: `Событие ${eventName}` });
}
