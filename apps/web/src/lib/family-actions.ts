"use server";

import { checkBlackjackSettings, Setting } from "@shelby/core";
import {
  canOpen,
  checkFamilyField,
  resolveFamilyActor,
  FAMILY_FIELDS,
  FAMILY_SETTINGS,
  type FamilyEffect,
  familyIdOf,
  familyRawValue,
  familySettingKey,
  mergeFamilySetting,
  readFamilyField,
} from "@shelby/core/site";
import { getSetting, saveFamilySettings, type FamilySettingWrite } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getFamilyRoleSettings, loadFamilyCheckContext } from "./family";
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
  /** Значения, которые человек видел, открыв страницу: кто-то успел поменять — не затираем. */
  baseline?: Record<string, unknown>,
): Promise<FamilySaveResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Менять настройки бота могут только администраторы панели." };
  const section = FAMILY_SETTINGS.find((s) => s.key === sectionKey);
  if (!section) return { ok: false, message: "Нет такого раздела." };

  const db = getDb();
  const ctx = await loadFamilyCheckContext();
  const loaded = new Map<string, unknown>();
  const load = async (key: string) => {
    if (!loaded.has(key)) loaded.set(key, await getSetting(db, key));
    return loaded.get(key);
  };
  const writes: FamilySettingWrite[] = [];
  const patches = new Map<string, Record<string, unknown>>();
  const changes: string[] = [];
  const effects = new Set<FamilyEffect>();
  for (const field of section.fields) {
    if (!Object.hasOwn(values, field.key)) continue;
    const current = readFamilyField(field, familyRawValue(field, await load(familySettingKey(field))));
    if (same(current, values[field.key])) continue;
    if (baseline && Object.hasOwn(baseline, field.key) && !same(current, baseline[field.key]))
      return {
        ok: false,
        message: `«${field.label}» уже изменили, пока страница была открыта. Обновите страницу и внесите правку заново.`,
      };
    const result = checkFamilyField(field, values[field.key], ctx);
    if ("error" in result) return { ok: false, message: result.error };
    if (field.distinctFrom && result.value !== null) {
      const other = familyIdOf(await load(field.distinctFrom));
      if (other && other === String(result.value)) {
        const what = FAMILY_FIELDS.get(field.distinctFrom)?.label ?? field.distinctFrom;
        return { ok: false, message: `${field.label}: этот канал уже выбран в «${what}», нужен другой.` };
      }
    }
    if (field.prop) {
      const key = familySettingKey(field);
      patches.set(key, { ...patches.get(key), [field.prop]: result.value });
    } else {
      writes.push({ key: field.key, value: result.value, resets: field.resets });
    }
    changes.push(result.log);
    for (const e of field.effects ?? []) effects.add(e);
  }
  for (const [key, patch] of patches) {
    const value = mergeFamilySetting(key, await load(key), patch);
    const problem = key === Setting.BLACKJACK ? checkBlackjackSettings(value) : null;
    if (problem) return { ok: false, message: problem };
    writes.push({ key, value });
  }
  if (!writes.length) return { ok: true, message: "Изменений нет." };

  // Доступ к панели: нельзя закрыть её самому себе (техадминистратор входит всегда).
  if (section.key === "access" && !viewer.access.admin) {
    const next = (key: string) => {
      const w = writes.find((x) => x.key === key);
      if (!w) return null;
      return new Set(Array.isArray(w.value) ? w.value.map(String) : []);
    };
    const roles = await getFamilyRoleSettings();
    const after = resolveFamilyActor({
      roleIds: viewer.familyMember && !viewer.familyMember.leftAt ? viewer.familyMember.roleIds : [],
      discordId: viewer.discordId,
      familyRoleId: roles.familyRoleId,
      managementRoleIds: roles.managementRoleIds,
      adminRoleIds: next("site_admin_role_ids") ?? roles.adminRoleIds,
      adminUserIds: next("site_admin_user_ids") ?? roles.adminUserIds,
    });
    if (!after.botAdmin)
      return {
        ok: false,
        message: "После этой правки вы потеряете доступ к панели: добавьте себя или свою роль.",
      };
  }

  await saveFamilySettings(db, viewer.discordId, writes, { changes, effects: [...effects] });
  revalidatePath("/famq/bot", "layout");
  revalidatePath("/famq");
  return {
    ok: true,
    message: effects.size ? "Сохранено. Бот обновит, что нужно, в течение нескольких секунд." : "Сохранено.",
  };
}
