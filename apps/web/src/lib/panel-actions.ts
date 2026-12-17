"use server";

import { Setting } from "@shelby/core";
import { botPanel, canOpen, checkPanelPublish, type PanelJob, PANEL_KEYS } from "@shelby/core/site";
import { enqueuePanelJob, getSetting, listFamilyChannels, toId } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export type PanelActionResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Задание боту по панелям: проверить, обновить одну или все, опубликовать. В Discord пишет бот;
 * результат — в реестре и отчёте задания (страница обновляется, пока бот не ответит).
 */
export async function requestPanels(job: PanelJob): Promise<PanelActionResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  const db = getDb();
  let clean: PanelJob;
  if (job.op === "check") clean = { op: "check" };
  else if (job.op === "refresh") {
    if (job.kind !== null && !PANEL_KEYS.includes(job.kind))
      return { ok: false, message: "Нет такой панели." };
    clean = { op: "refresh", kind: job.kind };
  } else if (job.op === "publish") {
    // Помощь с БП публикуется в форум из её настроек, остальные — в выбранный канал.
    const channelId =
      botPanel(job.kind)?.publish === "forum"
        ? (toId(await getSetting(db, Setting.BP_HELP_FORUM)) ?? "")
        : job.channelId;
    const channel = (await listFamilyChannels(db)).find((c) => c.channelId === channelId);
    const problem = checkPanelPublish(job.kind, channel ? channel.type : null);
    if (problem) return { ok: false, message: problem };
    clean = { op: "publish", kind: job.kind, channelId };
  } else return { ok: false, message: "Непонятное действие." };
  await enqueuePanelJob(db, viewer.discordId, clean);
  revalidatePath("/famq/bot/panels");
  return { ok: true, message: "Бот выполнит это в течение нескольких секунд." };
}
