/** Точка входа бота EMS: node dist/index.js (переменные — .env.example). */
import { createConsoleLog } from "@shelby/core";
import { createEmsBot } from "./bot";
import { loadConfig } from "./config";

const log = createConsoleLog("ems");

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
