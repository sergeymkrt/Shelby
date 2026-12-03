/**
 * Сборка и запуск бота, как MedicineBot.start() старого бота: база (с ожиданием готовности),
 * хранилище, загрузка модулей, подключение к Discord, синхронизация команд. Миграции схемы бот
 * не запускает (их применяет pre-deploy, `pnpm bot:migrate`), при старте только сверяет ревизию.
 */
import { createConsoleLog } from "@shelby/core";
import { Storage } from "@shelby/core/storage";
import { addLog, createDatabase, createSettingsStore, LATEST_MIGRATION, schemaRevision } from "@shelby/db";
import { Logger } from "@shelby/discord";
import {
  Client,
  Events,
  GatewayIntentBits,
  IntentsBitField,
  Options,
  Partials,
  type ClientEvents,
  type Interaction,
} from "discord.js";
import { MAX_CACHED_MESSAGES, type Config } from "../config";
import { reportEventError } from "./errors";
import { Loop } from "./loops";
import { Router } from "./router";
import { syncCommands } from "./sync";
import type { BotContext, Module } from "./types";

const log = createConsoleLog("shelby");

function createClient(): Client {
  // Как у старого бота: все непривилегированные интенты (disnake Intents.default())
  // плюс участники и текст сообщений. Presence старый бот не включал.
  const all = Object.values(GatewayIntentBits).filter(
    (bit): bit is GatewayIntentBits => typeof bit === "number",
  );
  return new Client({
    intents: new IntentsBitField(all).remove(GatewayIntentBits.GuildPresences),
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember, Partials.User],
    // В disnake кэш общий на 10 000 сообщений; в discord.js лимит на канал — не меньше старого.
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: MAX_CACHED_MESSAGES,
    }),
  });
}

export interface Bot {
  ctx: BotContext;
  router: Router;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createBot(config: Config, modules: Module[]): Bot {
  const client = createClient();
  const database = createDatabase(config.databaseUrl);
  const settings = createSettingsStore(database.db);
  const logger = new Logger(
    { getSetting: settings.getSetting, addLog: (row) => addLog(database.db, row) },
    client,
  );
  const router = new Router();
  const storage = Storage.fromEnv(process.env, (error) => log.error("Хранилище S3 не подключено", error));

  const ctx: BotContext = {
    client,
    config,
    database,
    db: database.db,
    settings,
    logger,
    storage,
    env: { settings, ownerId: config.ownerId, serverId: config.serverId },
    modules: [],
    failedModules: [],
    loops: [],
    startedAt: null,
    uptime() {
      return this.startedAt ? (performance.now() - this.startedAt.monotonic) / 1000 : null;
    },
    commands: () => router.allCommands(),
  };

  // Слушатели on_ready модулей: вызываются после загрузки участников сервера, как в disnake.
  const readyListeners: { name: string; run: () => Promise<void> }[] = [];

  async function loadModules(): Promise<void> {
    for (const module of modules) {
      try {
        await module.setup?.(ctx);
        for (const command of module.commands ?? []) router.addCommand(command);
        for (const component of module.persistent ?? []) router.addPersistent(component);
        for (const listener of module.components ?? []) router.addListener(listener);
        for (const listener of module.commandListeners ?? [])
          router.onSlashCommand("on_slash_command", listener);
        for (const listener of module.events ?? []) {
          if (listener.event === Events.ClientReady) {
            readyListeners.push({
              name: listener.name,
              run: () => (listener.run as (c: BotContext) => Promise<void>)(ctx),
            });
            continue;
          }
          client.on(listener.event as keyof ClientEvents, (...args: unknown[]) => {
            (listener.run as (c: BotContext, ...a: unknown[]) => Promise<void>)(ctx, ...args).catch((error) =>
              reportEventError(ctx, listener.name, error),
            );
          });
        }
        for (const definition of module.loops ?? []) ctx.loops.push(new Loop(definition));
        ctx.modules.push(module);
      } catch (error) {
        log.error(`Не удалось загрузить модуль ${module.name}`, error);
        ctx.failedModules.push(module.name);
      }
    }
  }

  client.on(Events.InteractionCreate, (interaction: Interaction) => {
    router.handle(ctx, interaction).catch((error) => reportEventError(ctx, "on_interaction", error));
  });

  client.once(Events.ClientReady, async (ready) => {
    log.info(
      `Вошёл как ${ready.user.tag} (ID ${ready.user.id}), сервер ${config.serverId}, владелец ${config.ownerId}`,
    );
    // disnake с интентом участников загружает всех участников до on_ready (chunk_guilds_at_startup):
    // без этого нет «до» в on_member_update и пустые списки ролей.
    const guild = ready.guilds.cache.get(config.serverId);
    if (guild) {
      try {
        await guild.members.fetch();
      } catch (error) {
        log.error("Не удалось загрузить участников сервера", error);
      }
    } else {
      log.warn(`Сервер ${config.serverId} не найден среди серверов бота`);
    }
    await syncCommands(ctx);
    for (const listener of readyListeners) {
      listener.run().catch((error) => reportEventError(ctx, listener.name, error));
    }
    for (const loop of ctx.loops) loop.start(ctx);
  });

  // Необработанные ошибки клиента (on_error старого бота для событий без своего обработчика).
  client.on(Events.Error, (error) => void reportEventError(ctx, "on_error", error));

  return {
    ctx,
    router,
    async start() {
      await database.waitReady({
        onRetry: (attempt, attempts, error) => {
          // Как getattr(exc, "orig", exc) у старого бота: показываем ошибку драйвера, а не обёртку Drizzle.
          const cause = (error as { cause?: unknown }).cause ?? error;
          log.warn(
            `БД недоступна (попытка ${attempt} из ${attempts}): ${cause instanceof Error ? cause.message : cause}`,
          );
        },
      });
      log.info(`База данных готова: ${database.label}`);
      // Миграции применяет pre-deploy (`pnpm bot:migrate`), сам бот схему не меняет.
      const revision = await schemaRevision(database.db);
      if (revision !== LATEST_MIGRATION) {
        log.warn(
          `Схема базы: ${revision ?? "миграций Drizzle нет"}, код ждёт ${LATEST_MIGRATION}: ` +
            "запусти pnpm bot:migrate (на Railway — pre-deploy)",
        );
      }
      if (storage) log.info(`Хранилище скриншотов: ${storage.label}`);
      else log.info("Хранилище скриншотов не задано: скриншоты прикладываются к сообщениям Discord");

      await loadModules();
      ctx.startedAt = { monotonic: performance.now(), wall: Date.now() };
      log.info(`Загружено модулей: ${ctx.modules.length}, подключаюсь к Discord`);
      await client.login(config.botToken);
    },
    async stop() {
      for (const loop of ctx.loops) loop.stop();
      await client.destroy();
      await database.close();
    },
  };
}
