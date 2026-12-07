import "server-only";

import {
  canOpen,
  type EmsPermission,
  emsCan,
  KB_SECTIONS,
  type KbSection,
  kbCategoryScope,
  kbTarget,
  parseKbCategories,
} from "@shelby/core/site";
import { getEmsNorms } from "@shelby/db/site";
import { getDb } from "./db";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

async function sectionsWith(viewer: Viewer, permission: EmsPermission): Promise<KbSection[]> {
  const actor = viewer.actor;
  if (!actor || !viewer.access.signedIn) return [];
  const grants = await getGrants();
  return KB_SECTIONS.filter((s) => emsCan(actor, { permission, ...kbTarget(s) }, grants).allowed);
}

/** Разделы базы знаний, которые человек правит: общий — CD/DCD, отдела — куратор и руководство (В5, Г6). */
export const editableKbSections = (viewer: Viewer) => sectionsWith(viewer, "publish");

/** Разделы, где человек ведёт категории: отдела — его старший состав, всех — руководство (№70). */
export const categoryKbSections = (viewer: Viewer) => sectionsWith(viewer, "configure");

/** Категории раздела и версия списка (0 — ещё не создавали). */
export async function kbCategories(s: KbSection): Promise<{ version: number; list: string[] }> {
  const row = await getEmsNorms(getDb(), kbCategoryScope(s));
  return { version: row?.version ?? 0, list: parseKbCategories(row?.data) };
}

/** Категории нескольких разделов. */
export async function kbCategoriesOf(sections: readonly KbSection[]) {
  const rows = await Promise.all(sections.map(async (s) => [s, (await kbCategories(s)).list] as const));
  return Object.fromEntries(rows) as Partial<Record<KbSection, string[]>>;
}

/** База знаний — для сотрудников EMS. */
export const canReadKb = (viewer: Viewer) => canOpen(viewer.access, "ems");

/** Разделы, которые человек читает: общий, свой отдел, HighStaff — старший состав; что правит — тоже. */
export async function readableKbSections(viewer: Viewer): Promise<KbSection[]> {
  if (!canReadKb(viewer)) return [];
  const [read, edit] = await Promise.all([sectionsWith(viewer, "view"), editableKbSections(viewer)]);
  return KB_SECTIONS.filter((s) => read.includes(s) || edit.includes(s));
}

/** Статью читает тот, кому открыт хотя бы один её раздел. */
export const canReadKbArticle = (readable: readonly KbSection[], sections: readonly KbSection[]) =>
  sections.some((s) => readable.includes(s));
