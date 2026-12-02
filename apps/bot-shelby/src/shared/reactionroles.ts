/** Роли за реакцию: эмодзи, эмбед и кнопки панели (cogs/reactionroles.py старого бота). */
import { COLORS, pyStrip, sliceChars } from "@shelby/core";
import type { RrItemRow, RrPanelRow } from "@shelby/db";
import { baseEmbed } from "@shelby/discord";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";

export const RR_PREFIX = "rr:";
export const MODES: Record<string, string> = { BUTTONS: "Кнопки", REACTIONS: "Реакции" };
/** Лимиты Discord: 25 кнопок, 20 реакций на сообщение. */
export const MAX_ITEMS: Record<string, number> = { BUTTONS: 25, REACTIONS: 20 };

// \w в Python — буквы и цифры Unicode и подчёркивание.
const CUSTOM_EMOJI = /^<(a?):([\p{L}\p{N}_]+):([0-9]+)>$/u;

export interface ParsedEmoji {
  name: string;
  id: string | null;
  animated: boolean;
}

/** «🎮», «<:имя:id>» или «<a:имя:id>» → эмодзи (PartialEmoji). */
export function parseEmoji(raw: string | null | undefined): ParsedEmoji | null {
  const text = pyStrip(raw ?? "");
  if (!text) return null;
  const match = CUSTOM_EMOJI.exec(text);
  if (match) return { name: match[2]!, id: match[3]!, animated: match[1] === "a" };
  return { name: text, id: null, animated: false };
}

/** str(PartialEmoji) в disnake: так эмодзи хранится в базе. */
export function emojiString(emoji: ParsedEmoji): string {
  return emoji.id ? `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>` : emoji.name;
}

/**
 * Ключ для сравнения эмодзи: ID у серверных, символ без вариационного селектора у обычных.
 * Принимает строку из базы или эмодзи реакции ({id, name}).
 */
export function emojiKey(
  emoji: string | { id: string | null; name: string | null } | null | undefined,
): string | null {
  if (emoji === null || emoji === undefined) return null;
  const parsed = typeof emoji === "string" ? parseEmoji(emoji) : emoji;
  if (!parsed) return null;
  if (parsed.id) return parsed.id;
  return (parsed.name ?? "").replaceAll("️", "");
}

export function panelEmbed(panel: RrPanelRow, items: RrItemRow[]): EmbedBuilder {
  const embed = baseEmbed(sliceChars(panel.title, 256), panel.description || "", COLORS.info);
  const lines = items.map((item) => {
    const emoji = item.emoji ? `${item.emoji} ` : "";
    const label = item.label ? ` — ${item.label}` : "";
    return `${emoji}<@&${item.roleId}>${label}`;
  });
  if (lines.length > 0) {
    const hint =
      panel.mode === "BUTTONS"
        ? "Нажми кнопку, чтобы получить роль, нажми ещё раз — чтобы снять."
        : "Поставь реакцию, чтобы получить роль, убери — чтобы снять.";
    embed.addFields(
      { name: "Роли", value: sliceChars(lines.join("\n"), 1024), inline: false },
      { name: "Как это работает", value: hint, inline: false },
    );
  }
  return embed;
}

export function panelComponents(panel: RrPanelRow, items: RrItemRow[]): ActionRowBuilder<ButtonBuilder>[] {
  if (panel.mode !== "BUTTONS") return [];
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  let row: ButtonBuilder[] = [];
  for (const item of items.slice(0, 25)) {
    const button = new ButtonBuilder()
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(`${RR_PREFIX}${panel.id}:${item.roleId}`);
    const label = sliceChars(item.label || "", 80);
    const emoji = parseEmoji(item.emoji);
    if (label) button.setLabel(label);
    if (emoji)
      button.setEmoji(
        emoji.id ? { id: emoji.id, name: emoji.name, animated: emoji.animated } : { name: emoji.name },
      );
    if (!label && !emoji) button.setLabel("Роль");
    row.push(button);
    if (row.length === 5) {
      rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(row));
      row = [];
    }
  }
  if (row.length > 0) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(row));
  return rows;
}
