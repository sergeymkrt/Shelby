"use server";

import { canOpen, MAINTENANCE_LABELS, MAINTENANCE_OPS, type MaintenanceOp } from "@shelby/core/site";
import { enqueueFamilyBotJob } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export type MaintenanceResult = { ok: boolean; message: string };

/** Поручить боту обслуживание. Только администраторы панели; бот пишет действие в лог настроек. */
export async function requestMaintenance(op: MaintenanceOp): Promise<MaintenanceResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  if (!(MAINTENANCE_OPS as readonly string[]).includes(op))
    return { ok: false, message: "Неизвестное действие." };
  await enqueueFamilyBotJob(getDb(), viewer.discordId, { changes: [], effects: [], maintenance: [op] });
  revalidatePath("/famq/bot/maintenance");
  return {
    ok: true,
    message:
      op === "restart"
        ? "Бот перезапустится в течение нескольких секунд и вернётся примерно через минуту."
        : `«${MAINTENANCE_LABELS[op]}»: бот выполнит в течение нескольких секунд. Результат — ниже.`,
  };
}
