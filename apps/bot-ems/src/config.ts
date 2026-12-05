/** Переменные окружения бота EMS (см. .env.example). */
export interface EmsBotConfig {
  botToken: string;
  serverId: string;
  databaseUrl: string;
  syncMinutes: number;
  /** Адрес сайта для ссылок в сообщениях (`https://…`); нет — сообщения без ссылок. */
  siteUrl: string | null;
  /** Как часто забирать очередь сайта, в секундах. */
  outboxSeconds: number;
  /** TEST_TOOLS=1: тестовая панель ролей (только тестовый сервер, см. test-panel.ts). */
  testTools: boolean;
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
  const outbox = Number(env.OUTBOX_SECONDS ?? 5);
  const siteUrl = env.SITE_URL?.trim() || null;
  if (siteUrl && !/^https?:\/\/[^/\s]+/.test(siteUrl))
    throw new Error(`SITE_URL — адрес сайта вида https://…, а не «${siteUrl}»`);
  return {
    botToken: env.BOT_TOKEN!.trim(),
    serverId,
    databaseUrl: env.DATABASE_URL!.trim(),
    syncMinutes: Number.isFinite(minutes) && minutes >= 1 ? minutes : 15,
    siteUrl: siteUrl?.replace(/\/+$/, "") ?? null,
    outboxSeconds: Number.isFinite(outbox) && outbox >= 1 ? outbox : 5,
    testTools: env.TEST_TOOLS?.trim() === "1",
  };
}
