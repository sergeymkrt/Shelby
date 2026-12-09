"use server";

import {
  isNotificationGroup,
  NOTIFICATION_CATEGORY_TITLE,
  type NotificationCategory,
} from "@shelby/core/site";
import {
  listNotifications,
  readAllNotifications,
  readNotificationsByLink,
  setNotificationPref,
} from "@shelby/db/site";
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

/** Человек открыл страницу, о которой были уведомления: они прочитаны, число на колокольчике обновится. */
export async function readVisited(links: string[]): Promise<void> {
  const { discordId } = await getViewer();
  if (!discordId || !Array.isArray(links)) return;
  const own = links.filter((l) => typeof l === "string").slice(0, 200);
  if (await readNotificationsByLink(getDb(), discordId, own)) revalidatePath("/", "layout");
}

export type PrefsState = { ok: boolean; message: string } | null;

/** Настройки групп уведомлений в профиле (№114): для каждой группы — на сайте и в Discord. */
export async function saveNotificationPrefs(_prev: PrefsState, form: FormData): Promise<PrefsState> {
  const { discordId } = await getViewer();
  if (!discordId) return { ok: false, message: "Войдите, чтобы менять настройки." };
  const groups = form.getAll("group").map(String).filter(isNotificationGroup);
  const db = getDb();
  for (const g of groups) {
    await setNotificationPref(db, discordId, g, {
      site: form.get(`${g}.site`) === "on",
      discord: form.get(`${g}.discord`) === "on",
    });
  }
  revalidatePath("/profile");
  return { ok: true, message: "Настройки сохранены." };
}

export interface RecentNotification {
  id: number;
  title: string;
  body: string | null;
  category: string;
  createdAt: string;
  unread: boolean;
}

/** Последние уведомления для меню колокольчика: открыть одно, не уходя со страницы. */
export async function recentNotifications(): Promise<RecentNotification[]> {
  const { discordId } = await getViewer();
  if (!discordId) return [];
  const rows = await listNotifications(getDb(), discordId, { limit: 8 });
  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    category: NOTIFICATION_CATEGORY_TITLE[n.category as NotificationCategory] ?? n.category,
    createdAt: n.createdAt.toISOString(),
    unread: n.readAt === null,
  }));
}
