/**
 * Маршрутизация interaction'ов, как disnake + bot.py старого бота:
 * - слэш-команда: событие slash_command (лог команд) → «Доступ к командам» → проверки команды → обработчик;
 *   ошибки — как on_slash_command_error;
 * - кнопки, списки, формы: постоянные компоненты по точному custom_id (persistent view) и слушатели модулей
 *   (on_button_click / on_dropdown / on_modal_submit), каждый сам выбирает свой префикс;
 * - autocomplete — обработчик параметра команды.
 */
import { createConsoleLog } from "@shelby/core";
import { commandAccessCheck, NoPermission } from "@shelby/discord";
import {
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Interaction,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { resolveLeaf } from "./commands";
import { reportComponentError, reportEventError } from "./errors";
import { safeReply, send } from "./reply";
import { CommandBlocked, checkCommandRule } from "../shared/commandRules";
import type { BotContext, ComponentListener, PersistentComponent, SlashCommand } from "./types";

const log = createConsoleLog("shelby");

/** Слушатели команд модулей (on_slash_command): например, лог «Использована команда». */
export type SlashCommandListener = (
  ctx: BotContext,
  interaction: ChatInputCommandInteraction,
) => Promise<void>;

export class Router {
  private readonly commands = new Map<string, SlashCommand>();
  private readonly persistent = new Map<string, PersistentComponent>();
  private readonly listeners: ComponentListener[] = [];
  private readonly slashListeners: { name: string; run: SlashCommandListener }[] = [];

  addCommand(command: SlashCommand): void {
    if (this.commands.has(command.name)) throw new Error(`Команда /${command.name} уже зарегистрирована`);
    this.commands.set(command.name, command);
  }

  addPersistent(component: PersistentComponent): void {
    const key = `${component.kind}:${component.customId}`;
    if (this.persistent.has(key)) throw new Error(`custom_id ${component.customId} уже зарегистрирован`);
    this.persistent.set(key, component);
  }

  addListener(listener: ComponentListener): void {
    this.listeners.push(listener);
  }

  onSlashCommand(name: string, run: SlashCommandListener): void {
    this.slashListeners.push({ name, run });
  }

  allCommands(): SlashCommand[] {
    return [...this.commands.values()];
  }

  async handle(ctx: BotContext, interaction: Interaction): Promise<void> {
    if (interaction.isChatInputCommand()) return this.handleCommand(ctx, interaction);
    if (interaction.isAutocomplete()) return this.handleAutocomplete(ctx, interaction);
    if (interaction.isButton()) return this.handleComponent(ctx, interaction, "button");
    if (interaction.isAnySelectMenu()) return this.handleComponent(ctx, interaction, "select");
    if (interaction.isModalSubmit()) return this.handleComponent(ctx, interaction, "modal");
  }

  private async handleCommand(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
    // disnake рассылает slash_command до проверок: команда логируется, даже если в ней отказали.
    for (const listener of this.slashListeners) {
      listener.run(ctx, interaction).catch((error) => reportEventError(ctx, listener.name, error));
    }

    const command = this.commands.get(interaction.commandName);
    if (!command) return;
    const leaf = resolveLeaf(command, interaction);
    try {
      await commandAccessCheck(interaction, ctx.env);
      const commit = await checkCommandRule(interaction, ctx.env);
      for (const check of command.subcommands ? (command.checks ?? []) : [])
        await check(interaction, ctx.env);
      for (const check of leaf?.checks ?? []) await check(interaction, ctx.env);
      if (!leaf) throw new Error(`Нет обработчика для /${qualifiedName(interaction)}`);
      commit();
      await leaf.run(ctx, interaction);
    } catch (error) {
      if (command.onError && (await command.onError(ctx, interaction, error).catch(() => false))) return;
      await this.commandError(ctx, interaction, error);
    }
  }

  private async commandError(
    ctx: BotContext,
    interaction: ChatInputCommandInteraction,
    error: unknown,
  ): Promise<void> {
    if (error instanceof CommandBlocked) {
      try {
        await send(interaction, { embeds: [error.embed], ephemeral: true, allowedMentions: { parse: [] } });
      } catch {
        // ответить уже нельзя
      }
      return;
    }
    if (error instanceof NoPermission) {
      await safeReply(interaction, error.message || "Недостаточно прав.");
      return;
    }
    // BotMissingPermissions («У бота нет прав.») в старом боте бросал только декоратор bot_has_permissions,
    // которого в коде нет: ошибки Discord «нет прав» идут общим путём.
    await ctx.logger.logException("slash_command_error", error, {
      user: interaction.user,
      message: `Команда /${qualifiedName(interaction)}`,
      metadata: { канал: interaction.channel ? interaction.channel.toString() : null },
    });
    await safeReply(interaction, "Произошла ошибка бота.");
  }

  private async handleAutocomplete(ctx: BotContext, interaction: AutocompleteInteraction): Promise<void> {
    const command = this.commands.get(interaction.commandName);
    if (!command) return;
    const sub = interaction.options.getSubcommand(false);
    const handlers = command.subcommands
      ? command.subcommands.find((leaf) => leaf.name === sub)?.autocomplete
      : command.autocomplete;
    const handler = handlers?.[interaction.options.getFocused(true).name];
    if (!handler) return;
    try {
      await handler(ctx, interaction);
    } catch (error) {
      log.error(`Ошибка подсказок /${interaction.commandName}`, error);
    }
  }

  private async handleComponent(
    ctx: BotContext,
    interaction: MessageComponentInteraction | ModalSubmitInteraction,
    kind: "button" | "select" | "modal",
  ): Promise<void> {
    const persistent = this.persistent.get(`${kind}:${interaction.customId}`);
    if (persistent) {
      const fallback = kind === "modal" ? "Ошибка при обработке формы." : "Ошибка при обработке кнопки.";
      const where =
        kind === "modal"
          ? `Модалка ${persistent.owner}`
          : `${persistent.owner}, элемент ${interaction.customId}`;
      try {
        await persistent.run(ctx, interaction);
      } catch (error) {
        await reportComponentError(ctx, interaction, error, where, persistent.errorReply ?? fallback);
      }
    }

    const eventName =
      kind === "button" ? "on_button_click" : kind === "select" ? "on_dropdown" : "on_modal_submit";
    await Promise.all(
      this.listeners
        .filter((listener) => listener.kind === kind)
        .map((listener) =>
          listener.run(ctx, interaction).catch((error) => reportEventError(ctx, eventName, error)),
        ),
    );
  }
}

/** «баллы выдать» — как qualified_name команды в disnake. */
export function qualifiedName(interaction: ChatInputCommandInteraction): string {
  return [
    interaction.commandName,
    interaction.options.getSubcommandGroup(false),
    interaction.options.getSubcommand(false),
  ]
    .filter(Boolean)
    .join(" ");
}
