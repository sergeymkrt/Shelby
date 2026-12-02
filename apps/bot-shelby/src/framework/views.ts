/**
 * Временные view (не persistent): кнопки на эфемерном сообщении, которые живут timeout секунд,
 * как disnake.ui.View(timeout=...) в старом боте. Обработчики привязаны к сообщению; ошибка — как BaseView:
 * лог «view_error» с текстом «<View>, элемент <custom_id>» и короткий эфемерный ответ.
 */
import type { Message, MessageComponentInteraction } from "discord.js";
import { reportComponentError } from "./errors";
import type { BotContext } from "./types";

export interface ViewHandlers {
  /** Имя класса view старого бота: попадает в текст ошибки. */
  owner: string;
  timeoutSeconds: number;
  errorReply?: string;
  handlers: Record<string, (interaction: MessageComponentInteraction) => Promise<void>>;
  onTimeout?: () => Promise<void>;
}

/**
 * Слушает компоненты сообщения, пока не истечёт таймаут без нажатий (таймер сбрасывается при каждом).
 * Возвращает коллектор: stop() — как View.stop() в disnake.
 */
export function attachView(ctx: BotContext, message: Message, view: ViewHandlers): { stop(): void } {
  const collector = message.createMessageComponentCollector({ idle: view.timeoutSeconds * 1000 });
  collector.on("collect", (interaction) => {
    const handler = view.handlers[interaction.customId];
    if (!handler) return;
    handler(interaction).catch((error) =>
      reportComponentError(
        ctx,
        interaction,
        error,
        `${view.owner}, элемент ${interaction.customId}`,
        view.errorReply ?? "Ошибка при обработке кнопки.",
      ),
    );
  });
  collector.on("end", (_, reason) => {
    if (reason === "idle") view.onTimeout?.().catch(() => undefined);
  });
  return collector;
}
