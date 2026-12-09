"use server";

import {
  canOpen,
  checkFamilyField,
  FAMILY_SETTINGS,
  type FamilyEffect,
  readFamilyField,
} from "@shelby/core/site";
import { getSetting, saveFamilySettings, type FamilySettingWrite } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";
import { getViewer } from "./viewer";

export type FamilySaveResult = { ok: true; message: string } | { ok: false; message: string };

/** Списки ролей сравниваем без порядка, словари — без порядка ключей и пустых значений. */
const normal = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(String).sort()
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([, x]) => x !== "" && x != null)
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : v;
const same = (a: unknown, b: unknown) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));

/**
 * Сохранить раздел настроек бота семьи (Е7): руководство семьи и техадминистратор. Пишутся только изменённые
 * поля, с проверками `/настройки`; бот получает задание — записать правку в лог и обновить, что нужно.
 */
export async function saveFamilySection(
  sectionKey: string,
  values: Record<string, unknown>,
): Promise<FamilySaveResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "family-lead"))
    return { ok: false, message: "Менять настройки бота может только руководство семьи." };
  const section = FAMILY_SETTINGS.find((s) => s.key === sectionKey);
  if (!section) return { ok: false, message: "Нет такого раздела." };

  const db = getDb();
  const ctx = await loadFamilyCheckContext();
  const writes: FamilySettingWrite[] = [];
  const changes: string[] = [];
  const effects = new Set<FamilyEffect>();
  for (const field of section.fields) {
    if (!Object.hasOwn(values, field.key)) continue;
    const current = readFamilyField(field, await getSetting(db, field.key));
    if (same(current, values[field.key])) continue;
    const result = checkFamilyField(field, values[field.key], ctx);
    if ("error" in result) return { ok: false, message: result.error };
    writes.push({ key: field.key, value: result.value, resets: field.resets });
    changes.push(result.log);
    for (const e of field.effects ?? []) effects.add(e);
  }
  if (!writes.length) return { ok: true, message: "Изменений нет." };

  await saveFamilySettings(db, viewer.discordId, writes, { changes, effects: [...effects] });
  revalidatePath("/famq/bot");
  revalidatePath("/famq");
  return {
    ok: true,
    message: effects.size ? "Сохранено. Бот обновит, что нужно, в течение нескольких секунд." : "Сохранено.",
  };
}
