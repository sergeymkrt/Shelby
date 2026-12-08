"use server";

import { checkDocTemplate } from "@shelby/core/site";
import { deleteEmsDocTemplate, saveEmsDocTemplate } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { canEditDocTemplates } from "./docs";
import { getViewer } from "./viewer";

export type TemplateResult =
  { ok: true; message: string; id: number; version: number } | { ok: false; message: string };

const DENIED = { ok: false as const, message: "Шаблоны правят HighStaff и руководство." };

export async function saveDocTemplate(
  id: number | null,
  version: number,
  raw: unknown,
): Promise<TemplateResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await canEditDocTemplates(viewer))) return DENIED;
  if ((id !== null && !Number.isSafeInteger(id)) || !Number.isSafeInteger(version))
    return { ok: false, message: "Обновите страницу." };
  const template = checkDocTemplate(raw);
  if (typeof template === "string") return { ok: false, message: template };
  const saved = await saveEmsDocTemplate(getDb(), { id, version, template }, viewer.discordId);
  if (!saved) return { ok: false, message: "Шаблон уже изменил кто-то другой: обновите страницу." };
  revalidatePath("/ems/documents");
  revalidatePath(`/ems/documents/templates/${saved.id}`, "layout");
  return { ok: true, message: "Сохранено.", ...saved };
}

export async function removeDocTemplate(id: number): Promise<{ ok: boolean; message: string }> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await canEditDocTemplates(viewer))) return DENIED;
  if (!Number.isSafeInteger(id) || !(await deleteEmsDocTemplate(getDb(), id, viewer.discordId)))
    return { ok: false, message: "Шаблон не найден." };
  revalidatePath("/ems/documents");
  return { ok: true, message: "Удалено." };
}
