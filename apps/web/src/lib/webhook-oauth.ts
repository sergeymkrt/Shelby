import "server-only";

import { isDiscordId } from "@shelby/core/site";
import { emsServerId, readEnv } from "@/lib/env";

/**
 * Вебхук канала через Discord OAuth (scope `webhook.incoming`): Discord сам спрашивает, в какой канал, создаёт
 * вебхук и отдаёт его сайту при обмене кода — ссылку никто не копирует. Адрес возврата
 * (`/admin/discord/webhook`) должен быть в Redirects приложения на портале разработчика Discord.
 */
export const WEBHOOK_OAUTH_COOKIE = "ems_webhook_oauth";
export const WEBHOOK_OAUTH_PATH = "/admin/discord/webhook";

/** Что сайт помнит между уходом в Discord и возвратом (cookie на 10 минут). */
export interface WebhookOAuthState {
  state: string;
  name: string;
  parentName: string | null;
}

export function encodeOAuthState(s: WebhookOAuthState): string {
  return Buffer.from(JSON.stringify(s), "utf8").toString("base64url");
}

export function decodeOAuthState(raw: string | undefined): WebhookOAuthState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<WebhookOAuthState>;
    if (typeof v.state !== "string" || v.state.length < 16) return null;
    return {
      state: v.state,
      name: typeof v.name === "string" ? v.name.slice(0, 100) : "",
      parentName: typeof v.parentName === "string" && v.parentName ? v.parentName.slice(0, 100) : null,
    };
  } catch {
    return null;
  }
}

function redirectUri(): string {
  return `${readEnv().authUrl.replace(/\/+$/, "")}${WEBHOOK_OAUTH_PATH}`;
}

/** Куда отправить человека: окно Discord с выбором канала на сервере EMS. */
export function webhookAuthorizeUrl(state: string): string {
  const env = readEnv();
  const q = new URLSearchParams({
    client_id: env.discordClientId,
    response_type: "code",
    scope: "webhook.incoming",
    redirect_uri: redirectUri(),
    state,
    prompt: "consent",
  });
  const server = emsServerId();
  if (server) {
    q.set("guild_id", server);
    q.set("disable_guild_select", "true");
  }
  return `https://discord.com/oauth2/authorize?${q}`;
}

export interface IncomingWebhook {
  id: string;
  token: string;
  channelId: string;
  guildId: string | null;
  name: string;
}

export type ExchangeResult = { ok: true; webhook: IncomingWebhook } | { ok: false; error: string };

/** Обменять код на вебхук. Ошибки — коды для страницы (`?webhook=<код>`). */
export async function exchangeWebhookCode(
  code: string,
  fetchFn: typeof fetch = fetch,
): Promise<ExchangeResult> {
  const env = readEnv();
  let body: { webhook?: Record<string, unknown> };
  try {
    const res = await fetchFn("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri(),
        client_id: env.discordClientId,
        client_secret: env.discordClientSecret,
      }),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, error: "exchange" };
    body = (await res.json()) as typeof body;
  } catch {
    return { ok: false, error: "network" };
  }
  const w = body.webhook;
  const id = typeof w?.id === "string" ? w.id : "";
  const token = typeof w?.token === "string" ? w.token : "";
  const channelId = typeof w?.channel_id === "string" ? w.channel_id : "";
  if (!isDiscordId(id) || !token || !isDiscordId(channelId)) return { ok: false, error: "exchange" };
  const guildId = typeof w?.guild_id === "string" ? w.guild_id : null;
  const server = emsServerId();
  if (server && guildId !== server) return { ok: false, error: "guild" };
  return {
    ok: true,
    webhook: { id, token, channelId, guildId, name: typeof w?.name === "string" ? w.name : "" },
  };
}

/** Тексты для `?webhook=<код>` на /admin/discord. */
export const WEBHOOK_OAUTH_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Канал подключён: сайт будет писать в него вебхуком." },
  denied: { ok: false, text: "В Discord нажали «Отмена» — канал не подключён." },
  state: { ok: false, text: "Ссылка устарела. Нажмите «Выбрать канал в Discord» ещё раз." },
  exchange: { ok: false, text: "Discord не отдал вебхук. Попробуйте ещё раз." },
  network: { ok: false, text: "Discord не ответил. Попробуйте ещё раз." },
  guild: { ok: false, text: "Выбран канал не на сервере EMS." },
  rights: { ok: false, text: "Каналы подключает только техадминистратор." },
};
