"use server";

import { canOpen, emsPanelMessage } from "@shelby/core/site";
import {
  enqueueOutbox,
  listEmsChannels,
  retryOutbox,
  setChangelogChannel,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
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

/** Канал списка изменений; пусто — не публиковать. Только техадминистратор. */
export async function saveChangelogChannel(form: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) return;
  const channelId = String(form.get("channelId") ?? "") || null;
  const db = getDb();
  const channel = (await listEmsChannels(db)).find((c) => c.channelId === channelId);
  if (channelId && !channel) return;
  if (await setChangelogChannel(db, channelId, viewer.discordId))
    await writeEmsAudit(db, {
      actorId: viewer.discordId,
      action: "changelog.channel",
      objectType: "outbox",
      objectId: channelId ?? "",
      summary: channel ? `Список изменений — в #${channel.name}` : "Список изменений не публикуется",
    });
  revalidatePath("/admin/discord");
}
