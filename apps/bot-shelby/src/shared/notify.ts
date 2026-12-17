/**
 * Оповещения по шаблонам панели (ТЗ веб-панели, раздел 7): эмбед из `notify_templates` с переменными.
 * Выключенное оповещение — null (кроме приветствия: его включает `welcome_dm_enabled`).
 */
import {
  type NotifyKind,
  NOTIFY_SPECS,
  notifyTemplate,
  renderNotify,
  Setting,
  sliceChars,
} from "@shelby/core";
import { baseEmbed, infoColor } from "@shelby/discord";
import type { EmbedBuilder } from "discord.js";
import type { BotContext } from "../framework/types";

export async function notifyEmbed(
  ctx: BotContext,
  kind: NotifyKind,
  vars: Readonly<Record<string, string>>,
  /** Текст вместо шаблонного (приветствие: текст из `welcome_dm_text`). */
  text?: string,
): Promise<EmbedBuilder | null> {
  const spec = NOTIFY_SPECS[kind];
  const t = notifyTemplate(kind, await ctx.settings.getSetting(Setting.NOTIFY_TEMPLATES));
  if (!spec.titleOnly && !t.enabled) return null;
  const color = t.color ?? spec.baseColor ?? infoColor();
  return baseEmbed(
    sliceChars(renderNotify(kind, t.title, vars), 256),
    sliceChars(renderNotify(kind, text ?? t.text, vars), 4000),
    color,
  );
}
