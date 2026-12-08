"use server";

import { canOpen, checkCleanup } from "@shelby/core/site";
import { runCleanup } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

/** Ж8: очистить выбранные группы. Только техадминистратор. */
export async function cleanData(keys: unknown, phrase: unknown): Promise<{ ok: boolean; message: string }> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "admin")) return { ok: false, message: "Нет доступа." };
  const list = checkCleanup(keys, phrase);
  if (typeof list === "string") return { ok: false, message: list };
  const removed = await runCleanup(getDb(), list, viewer.discordId);
  revalidatePath("/", "layout");
  return { ok: true, message: `Удалено записей: ${Object.values(removed).reduce((a, b) => a + b, 0)}.` };
}
