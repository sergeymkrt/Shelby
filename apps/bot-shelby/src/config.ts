/**
 * Переменные окружения. Имена и правила те же, что у старого бота (config.py):
 * пустая переменная (`SERVER_ID=` из .env.example) считается незаданной,
 * переменные окружения важнее .env (node --env-file их не перезаписывает).
 */

type Env = Record<string, string | undefined>;

export function env(source: Env, name: string, fallback?: string): string | undefined {
  const value = (source[name] ?? "").trim();
  return value || fallback;
}

/** Discord ID держим строкой: в number 64-битный ID теряет точность. */
export function envId(source: Env, name: string, fallback: string): string {
  const value = env(source, name, fallback)!;
  if (!/^\d+$/.test(value)) {
    throw new Error(`${name} должен быть числом (ID из Discord), сейчас: ${JSON.stringify(value)}`);
  }
  return value;
}

export function envInt(source: Env, name: string, fallback: string): number {
  const value = env(source, name, fallback)!;
  if (!/^-?\d+$/.test(value)) {
    throw new Error(`${name} должен быть целым числом, сейчас: ${JSON.stringify(value)}`);
  }
  return Number(value);
}

export function loadConfig(source: Env = process.env) {
  const dbPath = env(source, "DB_PATH", "medicine_bot.db")!;
  return {
    botToken: env(source, "BOT_TOKEN"),
    serverId: envId(source, "SERVER_ID", "1488650733023789227"),
    ownerId: envId(source, "OWNER_ID", "798548965258952765"),
    dbPath,
    databaseUrl: env(source, "DATABASE_URL", dbPath)!,
    backupKeep: envInt(source, "BACKUP_KEEP", "14"),
  };
}

export type Config = ReturnType<typeof loadConfig>;

export const BOT_NAME = "Shelby";

/** Сколько последних сообщений бот держит в памяти: только для них известно содержание удалённых. */
export const MAX_CACHED_MESSAGES = 10_000;
