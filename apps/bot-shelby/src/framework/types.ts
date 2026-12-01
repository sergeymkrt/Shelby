/**
 * Каркас бота: модуль = ког старого бота. Модуль объявляет слэш-команды, слушатели событий,
 * обработчики кнопок/списков/форм и планировщики. Каркас регистрирует команды на сервере,
 * маршрутизирует interaction'ы и ловит ошибки так же, как disnake + bot.py старого бота.
 */
import type { Database, Db, SettingsStore } from "@shelby/db";
import type { CommandCheck, Logger, PermissionEnv } from "@shelby/discord";
import type { Storage } from "@shelby/core/storage";
import type {
  APIApplicationCommandBasicOption,
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  GatewayDispatchPayload,
  MessageComponentInteraction,
  ModalSubmitInteraction,
} from "discord.js";
import type { Config } from "../config";
import type { Loop } from "./loops";

export interface BotContext {
  client: Client;
  config: Config;
  database: Database;
  db: Db;
  settings: SettingsStore;
  logger: Logger;
  /** S3-бакет или null (переменные не заданы). */
  storage: Storage | null;
  /** Окружение для проверок прав (requires, isManagement и т. п.). */
  env: PermissionEnv;
  /** Загруженные модули и те, что не загрузились (видно в /бот). */
  modules: Module[];
  failedModules: string[];
  loops: Loop[];
  /** performance.now() и Date.now() после загрузки модулей; null — ещё запускается. */
  startedAt: { monotonic: number; wall: number } | null;
  /** Секунды с запуска или null. */
  uptime(): number | null;
  /** Все команды для регистрации (нужно /бот для подсчёта). */
  commands(): SlashCommand[];
}

export type CommandRun = (ctx: BotContext, interaction: ChatInputCommandInteraction) => Promise<void>;
export type AutocompleteRun = (ctx: BotContext, interaction: AutocompleteInteraction) => Promise<void>;

export interface CommandLeaf {
  name: string;
  description: string;
  options?: APIApplicationCommandBasicOption[];
  /** Проверки как декораторы requires(...) / owner_only(...). */
  checks?: CommandCheck[];
  run: CommandRun;
  /** Подсказки по имени параметра. */
  autocomplete?: Record<string, AutocompleteRun>;
}

export interface SlashCommand {
  name: string;
  description: string;
  /** Команда только для сервера (guild_only или GuildCommandInteraction в старом боте): влияет на JSON регистрации. */
  guildOnly?: boolean;
  /** Обычная команда: options + run. Группа: subcommands (колбэк группы в старом боте — pass). */
  options?: APIApplicationCommandBasicOption[];
  checks?: CommandCheck[];
  run?: CommandRun;
  autocomplete?: Record<string, AutocompleteRun>;
  subcommands?: CommandLeaf[];
  /**
   * Своя обработка ошибок команд модуля (cog_slash_command_error): true — ошибка обработана,
   * общий обработчик не вызывается.
   */
  onError?: (ctx: BotContext, interaction: ChatInputCommandInteraction, error: unknown) => Promise<boolean>;
}

/** События клиента и сырое событие шлюза (raw: в типах ClientEvents его нет). */
export type BotEvents = ClientEvents & { raw: [packet: GatewayDispatchPayload, shardId: number] };

/**
 * Слушатель события. `name` — имя события в disnake (on_member_join): оно попадает в текст ошибки
 * «Событие on_member_join», как у старого бота.
 */
export interface EventListener<K extends keyof BotEvents = keyof BotEvents> {
  event: K;
  name: string;
  run: (ctx: BotContext, ...args: BotEvents[K]) => Promise<void>;
}

export function on<K extends keyof BotEvents>(
  event: K,
  name: string,
  run: (ctx: BotContext, ...args: BotEvents[K]) => Promise<void>,
): EventListener {
  return { event, name, run } as unknown as EventListener;
}

/**
 * Обработчик компонентов, который сам фильтрует custom_id (on_button_click / on_dropdown / on_modal_submit
 * в старом боте): вызывается для каждого interaction'а своего вида. Ошибки, которые он не поймал,
 * пишутся как «Событие on_button_click».
 */
export interface ComponentListener {
  kind: "button" | "select" | "modal";
  run: (ctx: BotContext, interaction: MessageComponentInteraction | ModalSubmitInteraction) => Promise<void>;
}

/**
 * Постоянная кнопка или форма с фиксированным custom_id (persistent view в старом боте). Ошибка в ней —
 * «view_error» с текстом «<View>, элемент <custom_id>» и ответ errorReply, как BaseView.
 */
export interface PersistentComponent {
  customId: string;
  kind: "button" | "select" | "modal";
  /** Имя класса view или модалки старого бота: попадает в текст ошибки. */
  owner: string;
  errorReply?: string;
  run: (ctx: BotContext, interaction: MessageComponentInteraction | ModalSubmitInteraction) => Promise<void>;
}

export interface LoopDefinition {
  /** Имя кога старого бота (Games, Birthdays): по нему подпись на странице «Здоровье». */
  cog: string;
  name: string;
  intervalMs: number;
  run: (ctx: BotContext) => Promise<void>;
}

export interface Module {
  /** Имя кога старого бота: cogs.core → «core». */
  name: string;
  commands?: SlashCommand[];
  events?: EventListener[];
  components?: ComponentListener[];
  persistent?: PersistentComponent[];
  loops?: LoopDefinition[];
  /** Слушатели вызова любой слэш-команды (on_slash_command): срабатывают до проверок прав. */
  commandListeners?: ((ctx: BotContext, interaction: ChatInputCommandInteraction) => Promise<void>)[];
  /** Вызывается при загрузке модуля; ошибка — модуль в списке незагрузившихся. */
  setup?: (ctx: BotContext) => Promise<void> | void;
}
