/** Эмбеды как utils/embeds.py старого бота: цвет из COLORS, футер «Shelby», время отправки. */
import { COLORS, FOOTER_TEXT } from "@shelby/core";
import { disableValidators, EmbedBuilder, type APIEmbed } from "discord.js";

// Конструкторы discord.js сами проверяют длины (в UTF-16) и бросают исключение до отправки.
// disnake такого не делает: решает Discord. Отключаем, чтобы поведение совпадало со старым ботом.
disableValidators();
// setTitle и setDescription проверяют длину и после disableValidators (правило «строка или null» в shapeshift
// выключатель не учитывает): заменяем их на то же присваивание без проверки.
EmbedBuilder.prototype.setTitle = function (this: EmbedBuilder, title: string | null) {
  this.data.title = title ?? undefined;
  return this;
};
EmbedBuilder.prototype.setDescription = function (this: EmbedBuilder, description: string | null) {
  this.data.description = description ?? undefined;
  return this;
};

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
