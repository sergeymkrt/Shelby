/** Переменные бота EMS (см. .env.example). */
export interface EmsBotConfig {
  databaseUrl: string;
  /** Адрес сайта для ссылок в сообщениях (`https://…`); нет — сообщения без ссылок. */
  siteUrl: string | null;
  /** Как часто забирать очередь сайта, в секундах. */
  outboxSeconds: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): EmsBotConfig {
  if (!env.DATABASE_URL?.trim())
    throw new Error("Не задана переменная DATABASE_URL. Заполни apps/bot-ems/.env (образец — .env.example)");
  const outbox = Number(env.OUTBOX_SECONDS ?? 5);
  const siteUrl = env.SITE_URL?.trim() || null;
  if (siteUrl && !/^https?:\/\/[^/\s]+/.test(siteUrl))
    throw new Error(`SITE_URL — адрес сайта вида https://…, а не «${siteUrl}»`);
  return {
    databaseUrl: env.DATABASE_URL.trim(),
    siteUrl: siteUrl?.replace(/\/+$/, "") ?? null,
    outboxSeconds: Number.isFinite(outbox) && outbox >= 1 ? outbox : 5,
  };
}
