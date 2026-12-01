/**
 * JSON регистрации команд — в том же виде, что отправляет disnake 2.12 (test/fixtures/old-commands.json):
 * guild-команды на SERVER_ID, без прав по умолчанию.
 */
import {
  ApplicationCommandOptionType,
  type APIApplicationCommandBasicOption,
  type APIApplicationCommandOptionChoice,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { CommandLeaf, SlashCommand } from "./types";

export function commandPayload(command: SlashCommand) {
  const options = command.subcommands
    ? command.subcommands.map((sub) => ({
        type: ApplicationCommandOptionType.Subcommand,
        name: sub.name,
        description: sub.description,
        // disnake не пишет пустой options у подкоманды (а у команды верхнего уровня пишет).
        ...(sub.options?.length ? { options: sub.options } : {}),
      }))
    : (command.options ?? []);
  return {
    type: 1,
    name: command.name,
    default_member_permissions: null,
    default_permission: true,
    nsfw: false,
    integration_types: [0],
    // disnake: guild_only / GuildCommandInteraction → contexts [0], иначе contexts null и dm_permission true.
    ...(command.guildOnly ? { contexts: [0] } : { contexts: null, dm_permission: true }),
    description: command.description,
    options,
  };
}

/** Обработчик, который нужно вызвать: сама команда или её подкоманда. */
export function resolveLeaf(
  command: SlashCommand,
  interaction: ChatInputCommandInteraction,
): CommandLeaf | null {
  if (!command.subcommands) {
    if (!command.run) return null;
    return {
      name: command.name,
      description: command.description,
      options: command.options,
      checks: command.checks,
      run: command.run,
      autocomplete: command.autocomplete,
    };
  }
  const sub = interaction.options.getSubcommand(false);
  return command.subcommands.find((leaf) => leaf.name === sub) ?? null;
}

// ---------- параметры с русскими именами, как commands.Param в disnake ----------

interface OptionExtra {
  required?: boolean;
  min_length?: number;
  max_length?: number;
  min_value?: number;
  max_value?: number;
  autocomplete?: boolean;
  choices?: APIApplicationCommandOptionChoice<string>[] | APIApplicationCommandOptionChoice<number>[];
  channel_types?: number[];
}

function option(
  type: ApplicationCommandOptionType,
  name: string,
  description: string,
  extra: OptionExtra = {},
) {
  const { required, ...rest } = extra;
  return {
    name,
    description,
    type,
    ...(required ? { required: true } : {}),
    ...rest,
  } as APIApplicationCommandBasicOption;
}

export const opt = {
  string: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.String, name, description, extra),
  integer: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.Integer, name, description, extra),
  number: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.Number, name, description, extra),
  boolean: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.Boolean, name, description, extra),
  user: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.User, name, description, extra),
  channel: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.Channel, name, description, extra),
  role: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.Role, name, description, extra),
  attachment: (name: string, description: string, extra?: OptionExtra) =>
    option(ApplicationCommandOptionType.Attachment, name, description, extra),
};

/** Общие параметры старого бота (utils/params.py). */
export const params = {
  user: (description = "Участник", extra?: OptionExtra) =>
    opt.user("участник", description, { required: true, ...extra }),
  reason: (description = "Причина", extra?: OptionExtra) =>
    opt.string("причина", description, { required: true, max_length: 500, ...extra }),
  amount: (description = "Количество баллов", extra?: OptionExtra) =>
    opt.integer("количество", description, { required: true, ...extra }),
};

/** Число подкоманд: (команд верхнего уровня, всего вызываемых). Для /бот. */
export function countCommands(commands: SlashCommand[]): [number, number] {
  return [commands.length, commands.reduce((sum, c) => sum + (c.subcommands?.length ?? 1), 0)];
}
