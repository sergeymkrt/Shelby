import "server-only";

import { EMS_DEPARTMENTS, type EmsDepartment, emsCan, isEmsDepartment } from "@shelby/core/site";
import type { EmsFormRow } from "@shelby/db/site";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/**
 * Кто правит формы (Ж3): техадминистратор — любые; куратор, Head и Dep Head — формы своего отдела, публикуют сразу;
 * общие формы (без отдела) — CD/DCD. Решает emsCan (configure + forms), ACD формы не правит.
 */
export async function canConfigureForms(viewer: Viewer, department: string): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  const d: EmsDepartment | null = isEmsDepartment(department) ? department : null;
  if (department && !d) return false;
  return emsCan(viewer.actor, { permission: "configure", object: "forms", department: d }, await getGrants())
    .allowed;
}

/** Отделы, формы которых человек может править: "" — общие. */
export async function configurableDepartments(viewer: Viewer): Promise<string[]> {
  const out: string[] = [];
  for (const d of ["", ...EMS_DEPARTMENTS]) if (await canConfigureForms(viewer, d)) out.push(d);
  return out;
}

export const canEditForm = (viewer: Viewer, form: EmsFormRow) => canConfigureForms(viewer, form.department);
