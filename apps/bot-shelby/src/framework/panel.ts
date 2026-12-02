/**
 * Эфемерные панели с перерисовкой (как View с clear_items() + add_item в disnake): компоненты собираются
 * заново при каждой перерисовке, у каждого — свой обработчик. Ряды компонентов — как row у disnake.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type Message,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import type { BotContext } from "./types";
import { attachView } from "./views";

export type PanelHandler = (i: MessageComponentInteraction) => Promise<void>;
export type PanelInteraction = MessageComponentInteraction | ModalSubmitInteraction;
export interface PanelPayload {
  content: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<never>[];
}

/** Значения выпадающего списка. */
export const selectValues = (i: MessageComponentInteraction) => (i as unknown as { values: string[] }).values;

/**
 * Редактирует эфемерное сообщение панели: правка отложенного ответа или update. Вложения снимаются
 * (attachments=[]), как при перерисовке в старом боте.
 */
export async function editPanel(interaction: PanelInteraction, payload: PanelPayload): Promise<void> {
  const data = { ...payload, attachments: [] };
  if (interaction.replied || interaction.deferred) await interaction.editReply(data);
  else if (interaction.isModalSubmit())
    await (interaction.isFromMessage() ? interaction.update(data) : interaction.reply(data));
  else await interaction.update(data);
}

/** Строитель компонентов с обработчиками по custom_id (как add_item + callback в disnake). */
export class PanelItems {
  handlers: Record<string, PanelHandler> = {};
  private buttons = new Map<number, ButtonBuilder[]>();
  private selects = new Map<number, unknown>();
  private counter = 0;

  constructor(private readonly prefix: string) {}

  id(name?: string): string {
    return name ?? `${this.prefix}:${this.counter++}`;
  }

  button(
    label: string,
    run: PanelHandler,
    row: number,
    style = ButtonStyle.Secondary,
    options: { disabled?: boolean; customId?: string; emoji?: string } = {},
  ): void {
    const customId = this.id(options.customId);
    this.handlers[customId] = run;
    const list = this.buttons.get(row) ?? [];
    const button = new ButtonBuilder()
      .setCustomId(customId)
      .setLabel(label)
      .setStyle(style)
      .setDisabled(options.disabled ?? false);
    if (options.emoji) button.setEmoji(options.emoji);
    list.push(button);
    this.buttons.set(row, list);
  }

  /** Кнопка-ссылка (без обработчика). */
  link(label: string, url: string, row: number): void {
    const list = this.buttons.get(row) ?? [];
    list.push(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url));
    this.buttons.set(row, list);
  }

  select(
    component: { setCustomId(id: string): unknown },
    run: PanelHandler,
    row: number,
    customId?: string,
  ): void {
    const id = this.id(customId);
    component.setCustomId(id);
    this.handlers[id] = run;
    this.selects.set(row, component);
  }

  build(): ActionRowBuilder<never>[] {
    const rows: ActionRowBuilder<never>[] = [];
    for (let row = 0; row < 5; row++) {
      const select = this.selects.get(row);
      if (select) rows.push(new ActionRowBuilder().addComponents(select as never) as never);
      const buttons = this.buttons.get(row);
      if (buttons) rows.push(new ActionRowBuilder().addComponents(buttons) as never);
    }
    return rows;
  }
}

export interface PanelOptions {
  /** Имя класса view старого бота: попадает в текст ошибки. */
  owner: string;
  timeoutSeconds: number;
  errorReply: string;
  /** Текущие обработчики: панель меняет их при каждой перерисовке. */
  handlers: () => Record<string, PanelHandler>;
  /** interaction_check: false — нажатие не обрабатывается (ответ уже дан). */
  check?: (i: MessageComponentInteraction) => Promise<boolean>;
  /** Что написать в сообщении панели по таймауту. */
  timeoutText: string;
}

/** Слушает компоненты сообщения панели; по таймауту правит исходный ответ команды. */
export function attachPanel(
  ctx: BotContext,
  origin: ChatInputCommandInteraction,
  message: Message,
  options: PanelOptions,
): { stop(): void } {
  const dispatch = new Proxy(
    {},
    {
      get: (_target, customId: string) => {
        const handler = options.handlers()[customId];
        if (!handler) return undefined;
        return async (i: MessageComponentInteraction) => {
          if (options.check && !(await options.check(i))) return;
          await handler(i);
        };
      },
    },
  ) as Record<string, PanelHandler>;
  return attachView(ctx, message, {
    owner: options.owner,
    timeoutSeconds: options.timeoutSeconds,
    errorReply: options.errorReply,
    handlers: dispatch,
    onTimeout: async () => {
      try {
        await origin.editReply({ content: options.timeoutText, embeds: [], components: [] });
      } catch {
        // сообщение уже удалено или токен истёк
      }
    },
  });
}

/** Эфемерный ответ «не твоя панель» и т. п. */
export const denyEphemeral = (i: MessageComponentInteraction, content: string) =>
  i.reply({ content, flags: MessageFlags.Ephemeral });
