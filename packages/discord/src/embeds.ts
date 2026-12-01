/** Эмбеды как utils/embeds.py старого бота: цвет из COLORS, футер «Shelby», время отправки. */
import { COLORS, FOOTER_TEXT } from "@shelby/core";
import { EmbedBuilder, type APIEmbed } from "discord.js";

export function baseEmbed(title: string, description = "", color: number = COLORS.info): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle(title)
    .setDescription(description || null)
    .setColor(color)
    .setTimestamp(new Date())
    .setFooter({ text: FOOTER_TEXT });
}

export const successEmbed = (title: string, description = "") =>
  baseEmbed(title, description, COLORS.success);
export const errorEmbed = (title: string, description = "") => baseEmbed(title, description, COLORS.error);
export const infoEmbed = (title: string, description = "") => baseEmbed(title, description, COLORS.info);
export const warningEmbed = (title: string, description = "") =>
  baseEmbed(title, description, COLORS.warning);
export const darkEmbed = (title: string, description = "") => baseEmbed(title, description, COLORS.dark);

/** Эмбед из JSON (формат Discord API). Без цвета берётся стандартный info. */
export function embedFromDict(data: APIEmbed): EmbedBuilder {
  return new EmbedBuilder({ color: COLORS.info, ...data });
}
