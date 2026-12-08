"use server";

import { getEmsMemberNames, getEmsMentionNames } from "@shelby/db/site";
import { getDb } from "./db";
import { getViewer } from "./viewer";

const ID = /^\d{15,20}$/;

/** Имена для упоминаний Discord в тексте: участники, роли, каналы сервера EMS. Только вошедшим с сервера. */
export async function resolveMentions(ids: unknown): Promise<Record<string, string>> {
  const viewer = await getViewer();
  if (!viewer.access.ems && !viewer.access.admin) return {};
  const list = Array.isArray(ids)
    ? ids.filter((x): x is string => typeof x === "string" && ID.test(x)).slice(0, 100)
    : [];
  if (!list.length) return {};
  const db = getDb();
  const [members, places] = await Promise.all([getEmsMemberNames(db, list), getEmsMentionNames(db, list)]);
  return Object.fromEntries([...members, ...places]);
}
