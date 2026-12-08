"use server";

import {
  checkNorms,
  checkPromotionTerms,
  isNormScope,
  NORM_SCOPE_TITLE,
  PROMOTION_TERMS_SCOPE,
} from "@shelby/core/site";
import { saveEmsNorms, writeEmsAudit } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { editableNormScopes } from "./norms";
import { getViewer } from "./viewer";

export type NormsResult = { ok: true; message: string; version: number } | { ok: false; message: string };

/** Сохранить нормативы новой версией поверх `base` (Ж4). */
export async function saveNorms(scope: unknown, base: unknown, raw: unknown): Promise<NormsResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !isNormScope(scope)) return { ok: false, message: "Нормативы не найдены." };
  if (!(await editableNormScopes(viewer)).includes(scope))
    return { ok: false, message: "Эти нормативы вам править нельзя." };
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0)
    return { ok: false, message: "Обновите страницу." };
  const norms = checkNorms(scope, raw);
  if (typeof norms === "string") return { ok: false, message: norms };
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope,
    base,
    data: JSON.stringify(norms),
    authorId: viewer.discordId,
  });
  if (version === null)
    return { ok: false, message: "Нормативы уже изменил кто-то другой. Обновите страницу." };
  await writeEmsAudit(db, {
    actorId: viewer.discordId,
    action: "norms.save",
    objectType: "norms",
    objectId: scope || "common",
    newValue: norms,
    summary: `Нормативы ${NORM_SCOPE_TITLE(scope)}: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  revalidatePath("/ems", "layout");
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}

/** Сохранить общие сроки повышения новой версией (№78): право — как у нормативов старшего состава. */
export async function savePromotionTerms(base: unknown, raw: unknown): Promise<NormsResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await editableNormScopes(viewer)).includes(""))
    return { ok: false, message: "Сроки повышения меняет руководство." };
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0)
    return { ok: false, message: "Обновите страницу." };
  const terms = checkPromotionTerms(raw);
  if (typeof terms === "string") return { ok: false, message: terms };
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: PROMOTION_TERMS_SCOPE,
    base,
    data: JSON.stringify(terms),
    authorId: viewer.discordId,
  });
  if (version === null) return { ok: false, message: "Сроки уже изменил кто-то другой. Обновите страницу." };
  await writeEmsAudit(db, {
    actorId: viewer.discordId,
    action: "norms.save",
    objectType: "norms",
    objectId: "promotion-terms",
    newValue: terms,
    summary: `Сроки повышения: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  revalidatePath("/ems", "layout");
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}
