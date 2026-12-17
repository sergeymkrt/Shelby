/**
 * Правила команд с веб-панели (`command_rules`): выключена, только в каналах, задержка между вызовами.
 * Проверка — в маршрутизаторе до проверок прав команды; задержка считается после всех проверок, перед запуском.
 * Владелец бота и право «Администратор» правила не ограничивают. Отказ — эмбед с ответом из правила.
 */
import {
  type CommandRule,
  commandRule,
  DEFAULT_COMMAND_REPLY,
  type CommandInfo,
  LOCKED_COMMANDS,
  renderCommandReply,
  Setting,
  sliceChars,
} from "@shelby/core";
import { baseEmbed, getGuildMember, invokedCommandName, isOwner, type PermissionEnv } from "@shelby/discord";
import { COLORS } from "@shelby/core";
import { type ChatInputCommandInteraction, type EmbedBuilder, PermissionFlagsBits } from "discord.js";
import type { SlashCommand } from "../framework/types";

/** Отказ по правилу команды: ответ — эмбед. */
export class CommandBlocked extends Error {
  constructor(readonly embed: EmbedBuilder) {
    super("Команда ограничена правилом");
    this.name = "CommandBlocked";
  }
}

/** Последний вызов: «команда:пользователь» → время, мс. */
const lastUse = new Map<string, number>();

export function resetCommandRules(): void {
  lastUse.clear();
}

async function exempt(interaction: ChatInputCommandInteraction, env: PermissionEnv): Promise<boolean> {
  if (isOwner(interaction.user, env)) return true;
  const member = await getGuildMember(interaction, env.serverId);
  return !!member?.permissions.has(PermissionFlagsBits.Administrator);
}

function blocked(interaction: ChatInputCommandInteraction, name: string, rule: CommandRule, reason: string) {
  const reply = rule.reply ?? DEFAULT_COMMAND_REPLY;
  const vars = { command: `/${name}`, reason, user: interaction.user.toString() };
  return new CommandBlocked(
    baseEmbed(
      sliceChars(renderCommandReply(reply.title, vars), 256),
      sliceChars(renderCommandReply(reply.text, vars), 4000),
      reply.color ?? COLORS.warning,
    ),
  );
}

/**
 * Проверить правило; `commit` — записать вызов для задержки (после проверок прав).
 * Возвращает функцию commit или бросает CommandBlocked.
 */
export async function checkCommandRule(
  interaction: ChatInputCommandInteraction,
  env: PermissionEnv,
  now = Date.now(),
): Promise<() => void> {
  const name = invokedCommandName(interaction);
  const noop = () => {};
  if (LOCKED_COMMANDS.has(interaction.commandName)) return noop;
  const rule = commandRule(await env.settings.getSetting(Setting.COMMAND_RULES), name);
  if (rule.enabled && !rule.channels.length && !rule.cooldown_sec) return noop;
  if (await exempt(interaction, env)) return noop;
  if (!rule.enabled) throw blocked(interaction, name, rule, `Команда /${name} выключена.`);
  if (rule.channels.length) {
    const ch = interaction.channel;
    const id = ch?.isThread() ? (ch.parentId ?? interaction.channelId) : interaction.channelId;
    if (!rule.channels.includes(id))
      throw blocked(
        interaction,
        name,
        rule,
        `Команду /${name} можно использовать только в ${rule.channels.map((c) => `<#${c}>`).join(", ")}.`,
      );
  }
  if (!rule.cooldown_sec) return noop;
  const key = `${name}:${interaction.user.id}`;
  const last = lastUse.get(key);
  if (last !== undefined && now - last < rule.cooldown_sec * 1000) {
    const left = Math.ceil((rule.cooldown_sec * 1000 - (now - last)) / 1000);
    throw blocked(interaction, name, rule, `Подождите ${left} сек. перед повторным вызовом /${name}.`);
  }
  return () => lastUse.set(key, now);
}

/** Реестр команд для сайта: листовые команды с описанием и параметрами. */
export function commandRegistry(
  modules: readonly { name: string; commands?: SlashCommand[] }[],
): CommandInfo[] {
  const out: CommandInfo[] = [];
  for (const m of modules) {
    for (const c of m.commands ?? []) {
      const leaves = c.subcommands
        ? c.subcommands.map((s) => ({
            name: `${c.name} ${s.name}`,
            description: s.description,
            options: s.options,
          }))
        : [{ name: c.name, description: c.description, options: c.options }];
      for (const l of leaves)
        out.push({
          name: l.name,
          description: l.description,
          module: m.name,
          options: (l.options ?? []).map((o) => ({
            name: o.name,
            description: o.description,
            required: "required" in o && o.required === true,
          })),
        });
    }
  }
  return out;
}
