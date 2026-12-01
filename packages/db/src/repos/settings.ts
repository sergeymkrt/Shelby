/**
 * Таблица settings: значение — JSON, как у старого бота (database/settings.py).
 * Читается через parseJson (Discord ID — строки), пишется в формате Python json.dumps (dumpsPy),
 * чтобы старый бот при откате прочитал то же самое.
 */
import { dumpsPy, parseJson } from "@shelby/core";
import { eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso, upsertSet } from "../helpers";
import { settings } from "../schema";

/** Значение настройки или defaultValue, если её нет. Не-JSON возвращается строкой (как json.loads → except). */
export async function getSetting<T = unknown>(db: Db, key: string, defaultValue?: T): Promise<T | unknown> {
  const rows = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  const raw = rows[0]?.value;
  if (raw === undefined || raw === null) return defaultValue;
  try {
    return parseJson(raw);
  } catch {
    return raw;
  }
}

export async function setSetting(
  db: Db,
  key: string,
  value: unknown,
  updatedBy?: string | null,
): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value: dumpsPy(value), updatedAt: nowIso(), updatedBy: updatedBy ?? null })
    .onDuplicateKeyUpdate(upsertSet(settings, ["value", "updatedAt", "updatedBy"]));
}

export async function deleteSetting(db: Db, key: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}

/** Discord ID из значения настройки: число или строка цифр. Как int(v) в Python: без ведущих нулей. */
export function toId(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return String(value);
  if (typeof value === "bigint" && value >= 0n) return value.toString();
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value).toString();
  return null;
}

/** Множество ID из значения-списка (как get_role_ids_setting: нечисловое пропускается). */
export function idsFromValue(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set();
  return new Set(value.map(toId).filter((id): id is string => id !== null));
}

/** Чтение и запись настроек. Модули получают его в контексте; в тестах его легко подменить. */
export interface SettingsStore {
  getSetting(key: string, defaultValue?: unknown): Promise<unknown>;
  setSetting(key: string, value: unknown, updatedBy?: string | null): Promise<void>;
  deleteSetting(key: string): Promise<void>;
}

export function createSettingsStore(db: Db): SettingsStore {
  return {
    getSetting: (key, defaultValue) => getSetting(db, key, defaultValue),
    setSetting: (key, value, updatedBy) => setSetting(db, key, value, updatedBy),
    deleteSetting: (key) => deleteSetting(db, key),
  };
}

/** Множество ID из настройки-списка (роли руководства, рекрутёров, автороли). Как get_role_ids_setting. */
export async function getIdsSetting(
  settings: Pick<SettingsStore, "getSetting">,
  key: string,
): Promise<Set<string>> {
  return idsFromValue(await settings.getSetting(key, []));
}

/** ID из одиночной настройки (канал, роль, человек) или null. */
export async function getIdSetting(
  settings: Pick<SettingsStore, "getSetting">,
  key: string,
): Promise<string | null> {
  return toId(await settings.getSetting(key));
}
