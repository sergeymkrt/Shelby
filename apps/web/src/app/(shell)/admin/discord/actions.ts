"use server";

import { BRIEFING_RULES_SCOPE, canOpen, emsPanelMessage, PSID_RULES_SCOPE } from "@shelby/core/site";
import {
  enqueueOutbox,
  getBriefingRules,
  getPsidRules,
  listEmsChannels,
  retryOutbox,
  saveEmsNorms,
  setChangelogChannel,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { canSetChannels } from "@/lib/discord-channels";
import { psidRights, textChannels } from "@/lib/psid-checks";
import { getViewer } from "@/lib/viewer";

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
