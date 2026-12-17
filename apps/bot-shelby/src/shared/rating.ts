/**
 * Рейтинг баллов в канале (ТЗ веб-панели, раздел 6): список, как у выговоров, — сообщения правятся на месте.
 * Обновляется после правки настроек, после изменения баллов на сайте и раз в RATING_MS, если что-то изменилось.
 */
import { BOT_NAME, ratingPages, Setting } from "@shelby/core";
import { listRating } from "@shelby/db";
import { infoColor } from "@shelby/discord";
import type { BotContext } from "../framework/types";
import { refreshListMessages } from "./listMessages";

export const RATING_MS = 10 * 60_000;
let lastShown: string | null = null;

/** Обновить рейтинг. force — даже если список не изменился. Возвращает текст проблемы или null. */
export async function refreshRating(ctx: BotContext, force = true): Promise<string | null> {
  if (!(await ctx.settings.getSetting(Setting.RATING_CHANNEL))) {
    lastShown = null;
    return null;
  }
  const rows = await listRating(ctx.db);
  const pages = ratingPages(rows);
  const shown = JSON.stringify(pages);
  if (!force && shown === lastShown) return null;
  const problem = await refreshListMessages(ctx, {
    channelKey: Setting.RATING_CHANNEL,
    messagesKey: Setting.RATING_MESSAGES,
    pages,
    title: `🏆 Рейтинг баллов ${BOT_NAME}`,
    footer: `Участников: ${rows.length} · обновлено`,
    color: infoColor(),
    unavailable: "канал рейтинга недоступен",
  });
  lastShown = problem ? null : shown;
  return problem;
}

/** Для тестов. */
export function resetRatingState(): void {
  lastShown = null;
}
