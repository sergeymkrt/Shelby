"use server";

import {
  BRIEFING_RULES_SCOPE,
  canOpen,
  CHANGELOG,
  changelogMessage,
  emsPanelMessage,
  isDiscordId,
  parseWebhookUrl,
  PSID_RULES_SCOPE,
} from "@shelby/core/site";
import {
  enqueueOutbox,
  getBriefingRules,
  getChangelogSettings,
  getPsidRules,
  listEmsChannels,
  removeEmsChannel,
  retryOutbox,
  saveEmsChannel,
  saveEmsNorms,
  setChangelogChannel,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { getDb } from "@/lib/db";
import { canSetChannels } from "@/lib/discord-channels";
import { emsServerId } from "@/lib/env";
import { psidRights, textChannels } from "@/lib/psid-checks";
import { getViewer } from "@/lib/viewer";
import {
  encodeOAuthState,
  WEBHOOK_OAUTH_COOKIE,
  WEBHOOK_OAUTH_PATH,
  webhookAuthorizeUrl,
} from "@/lib/webhook-oauth";

/** Ж5 «Повторить»: недоставленное сообщение — снова в очередь. Только техадминистратор. */
export async function retryDelivery(form: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) return;
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return;
  const db = getDb();
  if (await retryOutbox(db, id)) {
    await writeEmsAudit(db, {
      actorId: viewer.discordId,
      action: "outbox.retry",
      objectType: "outbox",
      objectId: String(id),
      summary: `Повтор доставки в Discord #${id}`,
    });
  }
  revalidatePath("/admin/discord");
}

/**
 * Ж5 «Панель сайта»: сообщение с кнопками-ссылками на сайт — в выбранный текстовый канал через очередь.
 * Каждая публикация — новое сообщение; старое удаляют в Discord руками. Только техадминистратор.
 */
export async function publishPanel(form: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) return;
  const channelId = String(form.get("channelId") ?? "");
  const db = getDb();
  const channel = (await listEmsChannels(db)).find((c) => c.channelId === channelId);
  if (!channel) return;
  const now = new Date();
  const queued = await enqueueOutbox(
    db,
    {
      kind: "channel",
      target: channelId,
      message: emsPanelMessage(),
      // Двойной щелчок не публикует панель дважды; повтор через 10 секунд — уже новое сообщение.
      dedupeKey: `panel:${channelId}:${Math.floor(now.getTime() / 10_000)}`,
    },
    now,
  );
  if (queued)
    await writeEmsAudit(db, {
      actorId: viewer.discordId,
      action: "panel.publish",
      objectType: "outbox",
      objectId: channelId,
      summary: `Панель сайта — в #${channel.name}`,
    });
  revalidatePath("/admin/discord");
}

export type ChannelState = { ok: boolean; message: string } | null;

/**
 * Канал из блока «Каналы»: список изменений и брифинги — техадминистратор и CD/DCD, график PSID — ещё и
 * куратор PSID.
 * Пусто — не публиковать.
 */
export async function saveChannel(
  what: "changelog" | "psid" | "briefings",
  _prev: ChannelState,
  form: FormData,
): Promise<ChannelState> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const allowed = what === "psid" ? (await psidRights(viewer)).configure : canSetChannels(viewer);
  if (!me || !allowed) return { ok: false, message: "Этот канал вам менять нельзя." };
  const channelId = String(form.get("channelId") ?? "") || null;
  const db = getDb();
  const channel = (await textChannels()).find((c) => c.channelId === channelId);
  if (channelId && !channel) return { ok: false, message: "Такого канала нет на сервере EMS." };
  const where = channel ? `в #${channel.name}` : "не публикуется";
  if (what === "changelog") {
    if (!(await setChangelogChannel(db, channelId, me)))
      return { ok: false, message: "Канал уже изменил кто-то другой. Обновите страницу." };
    await writeEmsAudit(db, {
      actorId: me,
      action: "changelog.channel",
      objectType: "outbox",
      objectId: channelId ?? "",
      summary: `Список изменений — ${where}`,
    });
  } else if (what === "briefings") {
    const { version, rules } = await getBriefingRules(db);
    const next = { ...rules, channelId };
    const saved = await saveEmsNorms(db, {
      scope: BRIEFING_RULES_SCOPE,
      base: version,
      data: JSON.stringify(next),
      authorId: me,
    });
    if (saved === null) return { ok: false, message: "Канал уже изменил кто-то другой. Обновите страницу." };
    await writeEmsAudit(db, {
      actorId: me,
      action: "norms.save",
      objectType: "norms",
      objectId: "briefings",
      oldValue: rules,
      newValue: next,
      summary: `Брифинги — ${where}`,
    });
    revalidatePath("/ems/briefings", "layout");
  } else {
    const { version, rules } = await getPsidRules(db);
    const next = { ...rules, channelId };
    const saved = await saveEmsNorms(db, {
      scope: PSID_RULES_SCOPE,
      base: version,
      data: JSON.stringify(next),
      authorId: me,
    });
    if (saved === null) return { ok: false, message: "Канал уже изменил кто-то другой. Обновите страницу." };
    await writeEmsAudit(db, {
      actorId: me,
      action: "norms.save",
      objectType: "norms",
      objectId: "psid-checks",
      oldValue: rules,
      newValue: next,
      summary: `График проверок PSID — ${where}`,
    });
    revalidatePath("/admin/norms");
    revalidatePath("/ems/psid/checks");
  }
  revalidatePath("/admin/discord");
  return { ok: true, message: "Сохранено." };
}

export type ServerChannelState = { ok: boolean; message: string } | null;

/** Что отвечает Discord на GET ссылки вебхука (без авторизации — секрет в ссылке). */
interface WebhookInfo {
  type?: number;
  channel_id?: string;
  guild_id?: string;
  name?: string;
}

/**
 * Добавить канал сервера EMS (только техадминистратор). Текстовый — ссылкой вебхука: сайт спрашивает у Discord,
 * какого он канала и сервера (только чтение), и запоминает. Голосовой — ID и названием, для экзаменов.
 */
export async function addServerChannel(
  _prev: ServerChannelState,
  form: FormData,
): Promise<ServerChannelState> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId)
    return { ok: false, message: "Каналы добавляет только техадминистратор." };
  const kind = form.get("kind") === "voice" ? "voice" : "text";
  const name = String(form.get("name") ?? "")
    .trim()
    .replace(/^#/, "");
  const parentName = String(form.get("parentName") ?? "").trim() || null;
  if (!name) return { ok: false, message: "Укажите название канала, как в Discord." };
  const db = getDb();
  if (kind === "voice") {
    const channelId = String(form.get("channelId") ?? "").trim();
    if (!isDiscordId(channelId))
      return { ok: false, message: "ID канала — 17–20 цифр (ПКМ по каналу → «Копировать ID»)." };
    await saveEmsChannel(db, { channelId, name, type: 2, parentName });
    await writeEmsAudit(db, {
      actorId: viewer.discordId,
      action: "channel.add",
      objectType: "outbox",
      objectId: channelId,
      summary: `Голосовой канал ${name} добавлен`,
    });
  } else {
    const hook = parseWebhookUrl(String(form.get("webhook") ?? ""));
    if (!hook)
      return { ok: false, message: "Это не ссылка вебхука Discord (https://discord.com/api/webhooks/…)." };
    let info: WebhookInfo;
    try {
      const res = await fetch(`https://discord.com/api/v10/webhooks/${hook.id}/${hook.token}`, {
        cache: "no-store",
      });
      if (!res.ok) return { ok: false, message: "Discord не нашёл такой вебхук: скопируйте ссылку заново." };
      info = (await res.json()) as WebhookInfo;
    } catch {
      return { ok: false, message: "Discord не ответил. Попробуйте ещё раз." };
    }
    if (info.type !== 1 || !info.channel_id || !isDiscordId(info.channel_id))
      return { ok: false, message: "Нужен обычный вебхук канала (Интеграции → Вебхуки)." };
    const server = emsServerId();
    if (server && info.guild_id !== server)
      return { ok: false, message: "Этот вебхук с другого сервера, а не с сервера EMS." };
    await saveEmsChannel(db, { channelId: info.channel_id, name, type: 0, parentName, webhook: hook });
    await writeEmsAudit(db, {
      actorId: viewer.discordId,
      action: "channel.add",
      objectType: "outbox",
      objectId: info.channel_id,
      summary: `Канал #${name} добавлен вебхуком «${info.name ?? ""}»`,
    });
  }
  revalidatePath("/admin/discord");
  return { ok: true, message: "Канал добавлен." };
}

/**
 * Подключить текстовый канал через Discord (только техадминистратор): сайт запоминает название и категорию на 10
 * минут и отправляет в окно Discord, где выбирают канал. Вебхук сайт получает на `/admin/discord/webhook`.
 */
export async function connectChannelViaDiscord(form: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) redirect("/admin/discord?webhook=rights");
  const state = randomBytes(24).toString("base64url");
  const name = String(form.get("name") ?? "")
    .trim()
    .replace(/^#/, "")
    .slice(0, 100);
  const parentName =
    String(form.get("parentName") ?? "")
      .trim()
      .slice(0, 100) || null;
  (await cookies()).set(WEBHOOK_OAUTH_COOKIE, encodeOAuthState({ state, name, parentName }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: WEBHOOK_OAUTH_PATH,
    maxAge: 600,
  });
  redirect(webhookAuthorizeUrl(state));
}

/**
 * Опубликовать последнюю запись списка изменений ещё раз (техадминистратор): например, если канал подключили
 * позже, чем бот её выпустил.
 */
export async function republishChangelog(): Promise<void> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) return;
  const db = getDb();
  const { channelId } = await getChangelogSettings(db);
  const entry = CHANGELOG.at(-1);
  if (!channelId || !entry) return;
  await enqueueOutbox(db, {
    kind: "channel",
    target: channelId,
    message: changelogMessage(entry),
    dedupeKey: `changelog:${entry.id}:${Date.now()}`,
  });
  await writeEmsAudit(db, {
    actorId: viewer.discordId,
    action: "changelog.republish",
    objectType: "outbox",
    objectId: channelId,
    summary: `Список изменений: запись ${entry.id} опубликована ещё раз`,
  });
  revalidatePath("/admin/discord");
}

/** Убрать канал из списка (вебхук сайт забывает; в Discord его удаляют руками). Только техадминистратор. */
export async function removeServerChannel(form: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) return;
  const channelId = String(form.get("channelId") ?? "");
  if (!isDiscordId(channelId)) return;
  const db = getDb();
  await removeEmsChannel(db, channelId);
  await writeEmsAudit(db, {
    actorId: viewer.discordId,
    action: "channel.remove",
    objectType: "outbox",
    objectId: channelId,
    summary: `Канал ${channelId} убран из списка`,
  });
  revalidatePath("/admin/discord");
}
