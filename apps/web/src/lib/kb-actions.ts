"use server";

import { canEditKbArticle, checkKbArticle, KB_SECTIONS, type KbSection } from "@shelby/core/site";
import { createEmsKbArticle, deleteEmsKbArticle, getEmsKbArticle, updateEmsKbArticle } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { editableKbSections } from "./kb";
import { getViewer } from "./viewer";

export type KbResult = { ok: true; id: number; message: string } | { ok: false; message: string };

export interface KbArticleDraft {
  title: string;
  summary: string;
  category: string;
  body: string;
  coverKey: string | null;
  sections: string[];
  related: number[];
}

const DENIED =
  "Править эту статью могут CD и DCD (общая база), руководство (инструкторы и HighStaff) и куратор отдела (база отдела).";

const refresh = (id?: number) => {
  revalidatePath("/ems/kb");
  revalidatePath("/ems/kb/highstaff");
  revalidatePath("/ems/kb/instructors");
  for (const d of ["pm", "in", "di", "psid", "had"]) revalidatePath(`/ems/${d}/kb`);
  if (id) revalidatePath(`/ems/kb/${id}`);
};

/**
 * Новая статья (id = null) или правка. Разделы, которые человек не правит, остаются как были: куратор PM
 * не может ни добавить статью в общую базу, ни убрать её оттуда.
 */
export async function saveKbArticle(
  id: number | null,
  draft: KbArticleDraft,
  expectedVersion: number,
): Promise<KbResult> {
  const viewer = await getViewer();
  if (!viewer.discordId) return { ok: false, message: DENIED };
  const editable = await editableKbSections(viewer);
  if (!editable.length) return { ok: false, message: DENIED };
  const existing = id === null ? null : Number.isSafeInteger(id) ? await getEmsKbArticle(getDb(), id) : null;
  if (id !== null && !existing) return { ok: false, message: "Статья не найдена: возможно, её удалили." };
  if (existing && !canEditKbArticle(editable, existing.sections)) return { ok: false, message: DENIED };

  const wanted = new Set(draft.sections);
  const kept: KbSection[] = existing ? existing.sections.filter((s) => !editable.includes(s)) : [];
  const sections = KB_SECTIONS.filter((s) => kept.includes(s) || (editable.includes(s) && wanted.has(s)));
  const input = checkKbArticle({ ...draft, sections });
  if (typeof input === "string") return { ok: false, message: input };

  const db = getDb();
  if (!existing) {
    const newId = await createEmsKbArticle(db, input, viewer.discordId);
    refresh(newId);
    return { ok: true, id: newId, message: "Статья создана." };
  }
  const r = await updateEmsKbArticle(db, existing.id, input, expectedVersion, viewer.discordId);
  if (!r.ok)
    return {
      ok: false,
      message:
        r.reason === "conflict"
          ? "Статью уже изменил кто-то другой. Скопируйте свой текст, обновите страницу и внесите правку заново."
          : "Статья не найдена: возможно, её удалили.",
    };
  refresh(existing.id);
  return { ok: true, id: existing.id, message: "Сохранено." };
}

export async function deleteKbArticle(id: number): Promise<KbResult> {
  const viewer = await getViewer();
  const article = Number.isSafeInteger(id) ? await getEmsKbArticle(getDb(), id) : null;
  if (!article || !viewer.discordId) return { ok: false, message: "Статья не найдена." };
  if (!canEditKbArticle(await editableKbSections(viewer), article.sections))
    return { ok: false, message: DENIED };
  await deleteEmsKbArticle(getDb(), id, viewer.discordId);
  refresh(id);
  return { ok: true, id, message: "Статья удалена." };
}
