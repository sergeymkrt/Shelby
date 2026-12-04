"use server";

import { isReminder } from "@shelby/core/site";
import { readAllNotifications, setReminderPref } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

/** «Отметить все прочитанными» на А5: только свои уведомления. */
export async function readAll(): Promise<void> {
  const { discordId } = await getViewer();
  if (!discordId) return;
  await readAllNotifications(getDb(), discordId);
  revalidatePath("/", "layout");
}

export type PrefsState = { ok: boolean; message: string } | null;

/** Настройки напоминаний в профиле: для каждого вида — на сайте и в Discord. Обязательные не выключаются. */
export async function saveReminderPrefs(_prev: PrefsState, form: FormData): Promise<PrefsState> {
  const { discordId } = await getViewer();
  if (!discordId) return { ok: false, message: "Войдите, чтобы менять настройки." };
  const reminders = form.getAll("reminder").map(String).filter(isReminder);
  const db = getDb();
  for (const r of reminders) {
    await setReminderPref(db, discordId, r, {
      site: form.get(`${r}.site`) === "on",
      discord: form.get(`${r}.discord`) === "on",
    });
  }
  revalidatePath("/profile");
  return { ok: true, message: "Настройки сохранены." };
}
