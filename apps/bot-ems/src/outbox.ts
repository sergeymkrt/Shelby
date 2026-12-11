/**
 * Доставка очереди сайта (ems_outbox) в каналы сервера EMS вебхуками. Бота на сервере EMS нет: вебхук канала
 * (его добавляют в /admin/discord) отправляет сообщение и правит своё же постоянное сообщение (`postKey`).
 * Личных сообщений и смены ролей вебхук не умеет: прежние ЛС из очереди помечаются недоставленными, смены ролей
 * очередь не берёт — их выдают руками по подсказке сайта.
 * Ошибка — повтор с нарастающей паузой; нет вебхука или доступа — сразу «не доставлено».
 */
import type { ConsoleLog } from "@shelby/core";
import { absoluteOutboxUrls, OUTBOX_PERMANENT_CODES, type OutboxMessage } from "@shelby/core/site";
import {
  type ClaimedOutbox,
  claimOutbox,
  type Db,
  getDiscordPost,
  getEmsChannelWebhook,
  markOutboxFailed,
  markOutboxSent,
  saveDiscordPost,
} from "@shelby/db";

export interface OutboxWorkerOptions {
  siteUrl: string | null;
  intervalSeconds: number;
  /** Адрес API Discord: в тестах — заглушка. */
  apiBase?: string;
  fetch?: typeof fetch;
}

const API = "https://discord.com/api/v10";

/** Кнопка-ссылка Discord в виде JSON. */
interface LinkButton {
  type: 2;
  style: 5;
  label: string;
  url: string;
  emoji?: { name: string; id?: string; animated?: boolean };
}

/** Тело запроса вебхука (подмножество Discord API). */
export interface WebhookBody {
  content?: string;
  embeds?: NonNullable<OutboxMessage["embeds"]>;
  components?: { type: 1; components: LinkButton[] }[];
  allowed_mentions: { parse: "users"[]; roles?: string[] };
}

/** Значок кнопки: эмодзи Юникода или свой эмодзи сервера `<:имя:ID>`. */
function emojiOf(text: string): LinkButton["emoji"] {
  const custom = /^<(a?):(\w+):(\d{17,20})>$/.exec(text.trim());
  return custom ? { name: custom[2]!, id: custom[3]!, animated: custom[1] === "a" } : { name: text };
}

/**
 * Сообщение очереди → тело запроса вебхука. Упоминания — только людей и явно разрешённых ролей
 * (mentionRoles), без @everyone. Кнопки — ссылки на сайт, по 5 в ряд, не больше 5 рядов.
 */
export function toWebhookBody(message: OutboxMessage, siteUrl: string | null): WebhookBody {
  const m = absoluteOutboxUrls(message, siteUrl);
  const buttons: LinkButton[] = (m.buttons ?? []).slice(0, 25).map((b) => ({
    type: 2,
    style: 5,
    label: b.label.slice(0, 80),
    url: b.url,
    ...(b.emoji ? { emoji: emojiOf(b.emoji) } : {}),
  }));
  const rows: WebhookBody["components"] = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push({ type: 1, components: buttons.slice(i, i + 5) });
  return {
    content: m.content?.slice(0, 2000) || undefined,
    embeds: m.embeds?.slice(0, 10),
    components: rows.length ? rows : undefined,
    allowed_mentions: m.mentionRoles?.length
      ? { parse: ["users"], roles: m.mentionRoles.slice(0, 5) }
      : { parse: ["users"] },
  };
}

/** Отказ до Discord или ответ Discord, после которого повторять бесполезно. */
export class OutboxRefused extends Error {}

/** Ошибка ответа Discord: код JSON-ошибки (10008 — нет сообщения) и HTTP-статус. */
export class WebhookError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
    message: string,
    /** Сколько ждать при 429, мс. */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
}

/** Код ошибки и окончательная ли она (повторять бесполезно). */
export function classifyError(error: unknown): { text: string; permanent: boolean } {
  if (error instanceof OutboxRefused) return { text: error.message, permanent: true };
  if (error instanceof WebhookError) {
    const text = `Discord ${error.code ?? error.status}: ${error.message}`;
    // 401/403/404 вебхука — его удалили или сменили секрет: нужен новый в /admin/discord.
    const permanent =
      (error.code !== null && OUTBOX_PERMANENT_CODES.has(error.code)) ||
      [400, 401, 403, 404].includes(error.status);
    return { text, permanent };
  }
  return { text: error instanceof Error ? error.message : String(error), permanent: false };
}

/** Нет сообщения: правим то, что удалили в канале, — отправляем заново. */
const UNKNOWN_MESSAGE = 10008;

export function createWebhookClient(options: { apiBase?: string; fetch?: typeof fetch } = {}) {
  const base = options.apiBase ?? API;
  const doFetch = options.fetch ?? fetch;

  async function call(
    method: "POST" | "PATCH",
    path: string,
    body: WebhookBody,
  ): Promise<{ id: string; channel_id: string }> {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", "user-agent": "ShelbyEMS (webhooks, 1.0)" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      // Не JSON (например, страница ошибки прокси) — ниже ошибка по статусу.
    }
    if (!res.ok) {
      const retry = typeof json.retry_after === "number" ? Math.ceil(json.retry_after * 1000) : null;
      throw new WebhookError(
        res.status,
        typeof json.code === "number" ? json.code : null,
        typeof json.message === "string" ? json.message : `HTTP ${res.status}`,
        retry,
      );
    }
    return { id: String(json.id), channel_id: String(json.channel_id) };
  }

  return {
    send: (hook: { id: string; token: string }, body: WebhookBody) =>
      call("POST", `/webhooks/${hook.id}/${hook.token}?wait=true&with_components=true`, body),
    edit: (hook: { id: string; token: string }, messageId: string, body: WebhookBody) =>
      call("PATCH", `/webhooks/${hook.id}/${hook.token}/messages/${messageId}?with_components=true`, body),
  };
}

export function createOutboxWorker(db: Db, options: OutboxWorkerOptions, log: ConsoleLog) {
  const hooks = createWebhookClient(options);
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  async function deliver(item: ClaimedOutbox) {
    if (item.kind === "dm")
      throw new OutboxRefused("Личные сообщения недоступны: бота на сервере EMS нет, уведомление — на сайте");
    if (item.kind !== "channel") throw new OutboxRefused(`Вид ${item.kind} бот не доставляет`);
    const body = toWebhookBody(item.message, options.siteUrl);
    const key = item.message.postKey;
    const post = key ? await getDiscordPost(db, key) : null;
    // Запоздалый повтор старой версии постоянного сообщения: новее уже применено.
    if (post && post.outboxId > item.id) return;
    const channelId = post?.channelId ?? item.target;
    const hook = await getEmsChannelWebhook(db, channelId);
    if (!hook) throw new OutboxRefused(`У канала ${channelId} нет вебхука: добавьте его в /admin/discord`);
    if (!key) {
      await hooks.send(hook, body);
      return;
    }
    // Постоянное сообщение: правим прежнее; его удалили — отправляем заново и запоминаем новое.
    if (post) {
      try {
        // Правка заменяет всё: пустые поля — убрать прежнее.
        await hooks.edit(hook, post.messageId, {
          ...body,
          content: body.content ?? "",
          embeds: body.embeds ?? [],
          components: body.components ?? [],
        });
        await saveDiscordPost(db, { postKey: key, channelId, messageId: post.messageId, outboxId: item.id });
        return;
      } catch (error) {
        // Сообщение удалили или его отправил прежний вебхук канала — шлём новое.
        if (!(error instanceof WebhookError) || (error.code !== UNKNOWN_MESSAGE && error.status !== 403))
          throw error;
      }
    }
    const sent = await hooks.send(hook, body);
    await saveDiscordPost(db, { postKey: key, channelId, messageId: sent.id, outboxId: item.id });
  }

  async function tick() {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const batch = await claimOutbox(db);
        if (!batch.length) break;
        for (const item of batch) {
          try {
            await deliver(item);
            await markOutboxSent(db, item.id);
          } catch (error) {
            const { text, permanent } = classifyError(error);
            const result = await markOutboxFailed(db, item.id, item.attempts, text, permanent);
            log.warn(
              `Очередь #${item.id} (${item.kind} ${item.target}): ${text} — ${result === "failed" ? "не доставлено" : "повторим"}`,
            );
            // Лимит Discord: подождать, сколько он просит, прежде чем слать дальше.
            if (error instanceof WebhookError && error.retryAfterMs)
              await new Promise((r) => setTimeout(r, Math.min(error.retryAfterMs!, 30_000)));
          }
        }
      }
    } catch (error) {
      log.error("Очередь: ошибка базы, повторим", error);
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      void tick();
      timer = setInterval(() => void tick(), options.intervalSeconds * 1000);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
