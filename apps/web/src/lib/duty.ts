import "server-only";

import { type DutyRules, EMS_DEPARTMENTS, type EmsDepartment, emsCan } from "@shelby/core/site";
import { getDutyRules } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Настройки дежурств (Ж4); не задавали — по умолчанию, версия 0. */
export const currentDutyRules = cache(async (): Promise<{ version: number; rules: DutyRules }> =>
  getDutyRules(getDb()),
);

/**
 * Что можно с дежурствами: отмечать свои (сотрудник), видеть историю сотрудников (all — всех, иначе
 * отделы из departments), исправлять время (fix — отделы), настраивать автозакрытие (configure).
 */
export async function dutyRights(viewer: Viewer) {
  const a = viewer.actor;
  const me = viewer.discordId;
  const none = {
    own: false,
    all: false,
    departments: [] as EmsDepartment[],
    fix: [] as EmsDepartment[],
    configure: false,
  };
  if (!a || !me || !viewer.access.signedIn) return none;
  const grants = await getGrants();
  const can = (r: Parameters<typeof emsCan>[1]) => emsCan(a, r, grants).allowed;
  const out = {
    ...none,
    own: can({ permission: "create", object: "duty", subjectId: me }),
    all: can({ permission: "view_all", object: "duty" }),
    configure: can({ permission: "configure", object: "duty" }),
  };
  for (const d of EMS_DEPARTMENTS) {
    if (out.all || can({ permission: "view_all", object: "duty", department: d })) out.departments.push(d);
    if (can({ permission: "override_decision", object: "duty", department: d, subjectId: "0" }))
      out.fix.push(d);
  }
  return out;
}

/** Может ли исправить конкретное дежурство (не своё — жёсткий запрет). */
export async function canFixDuty(viewer: Viewer, d: { userId: string; department: string }) {
  const a = viewer.actor;
  if (!a || !viewer.discordId) return false;
  return emsCan(
    a,
    {
      permission: "override_decision",
      object: "duty",
      department: (EMS_DEPARTMENTS as readonly string[]).includes(d.department)
        ? (d.department as EmsDepartment)
        : null,
      subjectId: d.userId,
    },
    await getGrants(),
  ).allowed;
}

/** Снять с идущего дежурства (№117): руководство, HighStaff HAD, HighStaff отдела сотрудника; себя — нет. */
export async function canStopDuty(viewer: Viewer, d: { userId: string; department: string }) {
  const a = viewer.actor;
  if (!a || !viewer.discordId) return false;
  return emsCan(
    a,
    {
      permission: "revoke",
      object: "duty",
      department: (EMS_DEPARTMENTS as readonly string[]).includes(d.department)
        ? (d.department as EmsDepartment)
        : null,
      subjectId: d.userId,
    },
    await getGrants(),
  ).allowed;
}
