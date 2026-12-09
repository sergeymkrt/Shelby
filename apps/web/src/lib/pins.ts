import "server-only";

import { getUserPref } from "@shelby/db/site";
import { getDb } from "./db";

/** Закреплённые пункты левой панели — у человека одни на всех устройствах (`site_user_prefs`). */
export const PINS_PREF = "nav.pins";
const MAX_PINS = 30;

/** Только адреса этого сайта: `/…`, не `//host`; не больше 30, без повторов. */
export function normalizePins(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ok = raw.filter((x): x is string => typeof x === "string" && x.length <= 200 && /^\/(?!\/)/.test(x));
  return [...new Set(ok)].slice(0, MAX_PINS);
}

/** Сохранённые закрепления или null, если человек их ещё не сохранял (тогда берём из браузера). */
export async function loadPins(discordId: string): Promise<string[] | null> {
  const raw = await getUserPref(getDb(), discordId, PINS_PREF);
  return raw === null ? null : normalizePins(raw);
}
