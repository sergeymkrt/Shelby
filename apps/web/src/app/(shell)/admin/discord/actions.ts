"use server";

import { canOpen } from "@shelby/core/site";
import { retryOutbox, writeEmsAudit } from "@shelby/db/site";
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
