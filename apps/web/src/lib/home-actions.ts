"use server";

import { EMS_HOME_PREF, normalizeEmsHomeLayout } from "@shelby/core/site";
import { setUserPref } from "@shelby/db/site";
import { getDb } from "./db";
import { getViewer } from "./viewer";

/** Порядок и свёрнутость блоков главной EMS: у каждого свои, хранятся на сайте. */
export async function saveHomeLayout(raw: unknown): Promise<boolean> {
  const viewer = await getViewer();
  if (!viewer.discordId) return false;
  await setUserPref(getDb(), viewer.discordId, EMS_HOME_PREF, normalizeEmsHomeLayout(raw));
  return true;
}
