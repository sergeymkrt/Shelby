import "server-only";

import { emsCan } from "@shelby/core/site";
import { type EmsQualificationRow, listEmsQualifications } from "@shelby/db/site";
import { getDb } from "./db";
import { employeeOptions, staffActors } from "./punishments";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Что можно с квалификацией: видеть (сотрудник), выдавать и отзывать, править страницу (куратор PSID, CD/DCD). */
export async function qualificationRights(viewer: Viewer) {
  const a = viewer.actor;
  const me = viewer.discordId;
  if (!a || !me || !viewer.access.signedIn) return { view: false, manage: false, configure: false };
  const grants = await getGrants();
  const can = (r: Parameters<typeof emsCan>[1]) => emsCan(a, r, grants).allowed;
  return {
    view: can({ permission: "view", object: "qualifications" }),
    // Чужому: себе выдать нельзя (жёсткий запрет), это проверяется при выдаче.
    manage: can({ permission: "assign", object: "qualifications", subjectId: "0" }),
    configure: can({ permission: "configure", object: "qualifications" }),
  };
}

/** Выдать или отозвать квалификацию этому человеку (себе — нельзя). */
export async function canManageQualification(
  viewer: Viewer,
  userId: string,
  permission: "assign" | "revoke",
) {
  const a = viewer.actor;
  if (!a || !viewer.discordId) return false;
  return emsCan(a, { permission, object: "qualifications", subjectId: userId }, await getGrants()).allowed;
}

export interface TherapistRegistry {
  /** Действующие записи сайта. */
  active: EmsQualificationRow[];
  /** Журнал выдачи и отзыва. */
  log: EmsQualificationRow[];
  /** Есть запись, нет роли «Терапевт» в Discord. */
  noRole: EmsQualificationRow[];
  /** Есть роль в Discord, нет записи на сайте. */
  noRecord: { discordId: string; name: string }[];
}

/** Терапевты: записи сайта и сверка с ролью Discord (роль сайт не меняет — только показывает расхождения). */
export async function therapistRegistry(): Promise<TherapistRegistry> {
  const db = getDb();
  const [log, staff, people] = await Promise.all([
    listEmsQualifications(db, "therapist"),
    staffActors(),
    employeeOptions(),
  ]);
  const active = log.filter((q) => q.activeUserId);
  const withRole = new Set(staff.filter(({ actor }) => actor.therapist).map(({ m }) => m.discordId));
  const recorded = new Set(active.map((q) => q.userId));
  const names = new Map(people.map((p) => [p.discordId, p.name]));
  return {
    active,
    log,
    noRole: active.filter((q) => !withRole.has(q.userId)),
    noRecord: [...withRole]
      .filter((id) => !recorded.has(id))
      .map((id) => ({ discordId: id, name: names.get(id) ?? id })),
  };
}
