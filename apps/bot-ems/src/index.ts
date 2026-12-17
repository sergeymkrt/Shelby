/** Точка входа бота EMS: node dist/index.js (переменные — .env.example). */
import { createConsoleLog } from "@shelby/core";
import { EMS_ENABLED } from "@shelby/core/site";
import { createEmsBot } from "./bot";
import { loadConfig } from "./config";

const log = createConsoleLog("ems");

// EMS-часть сайта выключена (`EMS_ENABLED`): очередь и таймеры не трогаем, процесс просто ждёт остановки.
if (!EMS_ENABLED) {
  log.info("EMS на сайте выключен (EMS_ENABLED = false): бот EMS ничего не делает");
  setInterval(() => undefined, 1 << 30);
  process.on("SIGTERM", () => process.exit(0));
  process.on("SIGINT", () => process.exit(0));
  await new Promise<never>(() => undefined);
}

let bot: ReturnType<typeof createEmsBot>;
try {
  bot = createEmsBot(loadConfig(), log);
} catch (error) {
  log.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info(`${signal}: бот EMS останавливается`);
  try {
    await bot.stop();
  } finally {
    process.exit(0);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

try {
  await bot.start();
} catch (error) {
  log.error("Бот EMS не запустился", error);
  process.exit(1);
}
