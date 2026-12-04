import "server-only";

import { canOpen, emsCan, KB_SECTIONS, type KbSection, kbDepartment } from "@shelby/core/site";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Разделы базы знаний, которые человек правит: общий — руководство, отдела — куратор (В5, Г6). */
export async function editableKbSections(viewer: Viewer): Promise<KbSection[]> {
  if (!viewer.actor || !viewer.access.signedIn) return [];
  const grants = await getGrants();
  return KB_SECTIONS.filter(
    (s) =>
      emsCan(viewer.actor!, { permission: "publish", object: "kb", department: kbDepartment(s) }, grants)
        .allowed,
  );
}

/** Статью правит тот, кто правит хотя бы один её раздел. */
export const canEditKbArticle = (editable: readonly KbSection[], sections: readonly KbSection[]) =>
  sections.some((s) => editable.includes(s));

/** База знаний — для сотрудников EMS. */
export const canReadKb = (viewer: Viewer) => canOpen(viewer.access, "ems");
