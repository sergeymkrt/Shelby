/**
 * Вебхуки каналов сервера EMS. Бота на сервере EMS нет: сайт пишет в канал только вебхуком, который создают в
 * настройках канала Discord («Интеграции → Вебхуки») и вставляют ссылкой в /admin/discord.
 */

/** Ссылка вебхука → ID и секрет; null — это не ссылка вебхука Discord. */
export function parseWebhookUrl(url: string): { id: string; token: string } | null {
  const m =
    /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/(\d{17,20})\/([\w-]{20,128})\/?(?:\?.*)?$/.exec(
      url.trim(),
    );
  return m ? { id: m[1]!, token: m[2]! } : null;
}

/** ID канала Discord: 17–20 цифр. */
export const isDiscordId = (v: string) => /^\d{17,20}$/.test(v);
