/**
 * Модальные формы как disnake.ui.Modal + BaseModal старого бота: форма показывается в ответ на interaction,
 * ответ обрабатывается колбэком (ждём до 10 минут, как таймаут модалки в disnake). Ошибка в колбэке —
 * «view_error» с текстом «Модалка <Класс>» и короткий эфемерный ответ errorReply.
 */
import {
  ActionRowBuilder,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { reportComponentError } from "./errors";
import type { BotContext } from "./types";

export interface TextField {
  customId: string;
  label: string;
  /** paragraph — многострочное поле (TextInputStyle.paragraph). */
  paragraph?: boolean;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  placeholder?: string;
  value?: string;
}

export interface ModalOptions {
  /** Имя класса модалки старого бота: попадает в текст ошибки. */
  owner: string;
  /** Фиксированный custom_id формы, если он был у старого бота (иначе — свой для каждого показа). */
  customId?: string;
  title: string;
  fields: TextField[];
  /** Готовые компоненты формы (Label с выбором канала, чекбоксами и т. п.) вместо fields. */
  components?: (ActionRowBuilder<TextInputBuilder> | LabelBuilder)[];
  errorReply?: string;
  timeoutMs?: number;
  onSubmit: (interaction: ModalSubmitInteraction) => Promise<void>;
}

const MODAL_TIMEOUT_MS = 600_000;

export function buildTextInput(field: TextField): TextInputBuilder {
  const input = new TextInputBuilder()
    .setCustomId(field.customId)
    .setLabel(field.label)
    .setStyle(field.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
    .setRequired(field.required ?? true);
  if (field.minLength !== undefined) input.setMinLength(field.minLength);
  if (field.maxLength !== undefined) input.setMaxLength(field.maxLength);
  if (field.placeholder !== undefined) input.setPlaceholder(field.placeholder);
  if (field.value !== undefined && field.value !== "") input.setValue(field.value);
  return input;
}

/** Показывает форму и обрабатывает её отправку. */
export async function showModal(
  ctx: BotContext,
  interaction: ChatInputCommandInteraction | MessageComponentInteraction,
  options: ModalOptions,
): Promise<void> {
  const customId = options.customId ?? `${options.owner}:${interaction.id}`;
  const modal = new ModalBuilder().setCustomId(customId).setTitle(options.title);
  if (options.components) {
    for (const component of options.components) {
      if (component instanceof LabelBuilder) modal.addLabelComponents(component);
      else modal.addComponents(component);
    }
  } else {
    modal.addComponents(
      options.fields.map((field) =>
        new ActionRowBuilder<TextInputBuilder>().addComponents(buildTextInput(field)),
      ),
    );
  }
  await interaction.showModal(modal);

  let submitted: ModalSubmitInteraction;
  try {
    submitted = await interaction.awaitModalSubmit({
      time: options.timeoutMs ?? MODAL_TIMEOUT_MS,
      filter: (i) => i.customId === customId && i.user.id === interaction.user.id,
    });
  } catch {
    return; // форму закрыли или не отправили вовремя
  }
  try {
    await options.onSubmit(submitted);
  } catch (error) {
    await reportComponentError(
      ctx,
      submitted,
      error,
      `Модалка ${options.owner}`,
      options.errorReply ?? "Ошибка при обработке формы.",
    );
  }
}

/**
 * Форма с фиксированным custom_id, ответ на которую обрабатывает слушатель модуля по префиксу
 * (как send_modal без колбэка в старом боте): так форма работает и после перезапуска бота.
 */
export function buildModal(customId: string, title: string, fields: TextField[]): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title)
    .addComponents(
      fields.map((field) => new ActionRowBuilder<TextInputBuilder>().addComponents(buildTextInput(field))),
    );
}
