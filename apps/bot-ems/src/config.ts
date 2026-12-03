/** Переменные окружения бота EMS (см. .env.example). */
export interface EmsBotConfig {
  botToken: string;
  serverId: string;
  databaseUrl: string;
  syncMinutes: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): EmsBotConfig {
  const missing = ["BOT_TOKEN", "SERVER_ID", "DATABASE_URL"].filter((k) => !env[k]?.trim());
  if (missing.length) {
    throw new Error(
      `Не заданы переменные: ${missing.join(", ")}. Заполни apps/bot-ems/.env (образец — .env.example)`,
    );
  }
  const serverId = env.SERVER_ID!.trim();
  if (!/^\d{17,20}$/.test(serverId))
    throw new Error(`SERVER_ID — ID сервера Discord из цифр, а не «${serverId}»`);
  const minutes = Number(env.SYNC_MINUTES ?? 15);
  return {
    botToken: env.BOT_TOKEN!.trim(),
    serverId,
    databaseUrl: env.DATABASE_URL!.trim(),
    syncMinutes: Number.isFinite(minutes) && minutes >= 1 ? minutes : 15,
  };
}
