"use server";

import { setUserPref } from "@shelby/db/site";
import { getDb } from "./db";
import { normalizePins, PINS_PREF } from "./pins";
import { getViewer } from "./viewer";

/** Сохранить свои закрепления левой панели. */
export async function savePins(raw: unknown): Promise<boolean> {
  const viewer = await getViewer();
  if (!viewer.discordId) return false;
  await setUserPref(getDb(), viewer.discordId, PINS_PREF, normalizePins(raw));
  return true;
}
