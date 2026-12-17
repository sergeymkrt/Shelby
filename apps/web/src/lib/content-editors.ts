import "server-only";

import { emsCan } from "@shelby/core/site";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/**
 * Кто кроме техадминистратора правит блоки ✎ страницы: «Терапевт» (Д10) — куратор PSID и CD/DCD
 * (configure по квалификациям), «Семья Shelby» (Е1) — руководство семьи.
 */
export async function contentEditor(viewer: Viewer, page: string): Promise<boolean> {
  if (page === "/famq" || page === "/famq/home") return viewer.family.lead;
  const a = viewer.actor;
  if (!a || !viewer.discordId) return false;
  if (page === "/ems/work/therapist")
    return emsCan(a, { permission: "configure", object: "qualifications" }, await getGrants()).allowed;
  return false;
}
