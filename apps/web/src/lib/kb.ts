import "server-only";

import {
  canOpen,
  type EmsPermission,
  emsCan,
  KB_SECTIONS,
  type KbSection,
  kbTarget,
} from "@shelby/core/site";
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
