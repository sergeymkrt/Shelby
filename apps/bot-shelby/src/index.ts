/** Точка входа бота семьи Shelby: node dist/index.js (переменные — как у старого бота, см. .env.example). */
import { createConsoleLog } from "@shelby/core";
import { loadConfig } from "./config";
import { createBot } from "./framework/bot";
import { MODULES } from "./modules";

const log = createConsoleLog("shelby");

const config = loadConfig();
if (!config.botToken) {
  log.error("BOT_TOKEN не найден. Заполни apps/bot-shelby/.env или задай переменную окружения BOT_TOKEN");
  process.exit(1);
}

let bot: ReturnType<typeof createBot>;
try {
  bot = createBot(config, MODULES);
} catch (error) {
  log.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

let stopping = false;
async function shutdown(signal: string, code = 0) {
  if (stopping) return;
  stopping = true;
  log.info(`${signal}: бот останавливается`);
  try {
    await bot.stop();
  } finally {
    process.exit(code);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
// Перезапуск с сайта («Обслуживание»): код 1 — Railway перезапускает процесс (Restart Policy On Failure).
process.on("SIGUSR2", () => void shutdown("SIGUSR2 (перезапуск с сайта)", 1));

try {
  await bot.start();
} catch (error) {
  log.error("Бот не запустился", error);
  process.exit(1);
}
