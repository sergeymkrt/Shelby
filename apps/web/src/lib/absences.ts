import "server-only";

import {
  ABSENCE_RULES_SCOPE,
  type AbsenceRules,
  type AbsenceSlot,
  absenceSlotsOf,
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  emsCan,
  holds,
  isChief,
  isEmsDepartment,
  isHighStaffOf,
  needsTripleApproval,
  parseAbsenceRules,
} from "@shelby/core/site";
import { type EmsAbsenceRow, getEmsNorms, listEmsAbsenceApprovals, listEmsRanks } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { listMemberDetails } from "./public-ems";
import { staffActors } from "./punishments";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Действующие настройки отсутствий (Ж4); не задавали — пустые лимиты, версия 0. */
export const currentAbsenceRules = cache(async (): Promise<{ version: number; rules: AbsenceRules }> => {
  const row = await getEmsNorms(getDb(), ABSENCE_RULES_SCOPE);
  return { version: row?.version ?? 0, rules: parseAbsenceRules(row?.data) };
});

const dep = (d: string): EmsDepartment | null => (isEmsDepartment(d) ? d : null);
const DEPARTMENTS: readonly ("" | EmsDepartment)[] = ["", ...EMS_DEPARTMENTS];

async function can(actor: EmsActor, request: Parameters<typeof emsCan>[1]) {
  return emsCan(actor, request, await getGrants()).allowed;
}

/** Автор для прав: правилу нужен только признак HighStaff на момент подачи. */
const authorOf = (a: { subjectId: string; highStaff: boolean }): EmsActor => ({
  discordId: a.subjectId,
  roleIds: new Set(),
  employee: true,
  departments: new Set(),
  positions: new Map(),
  highStaff: a.highStaff,
  cd: false,
  dcd: false,
  acd: false,
  therapist: false,
  admin: false,
});

/** Реестр Г5б: каких отделов видно (undefined в выдаче visibleAbsenceDepartments — все) и настройки. */
export async function absenceRights(viewer: Viewer) {
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn) return { view: [] as string[], all: false, configure: false };
  const view: string[] = [];
  for (const d of DEPARTMENTS)
    if (await can(a, { permission: "view", object: "absences", department: dep(d) })) view.push(d);
  const configure = await can(a, { permission: "configure", object: "absences", department: null });
  return { view, all: view.length === DEPARTMENTS.length, configure };
}

export async function visibleAbsenceDepartments(viewer: Viewer): Promise<string[] | undefined> {
  const r = await absenceRights(viewer);
  return r.all ? undefined : r.view;
}

/**
 * Что можно с отсутствием: смотреть, решать (обычное — одобрить или отклонить; отпуск HighStaff — дать
 * своё согласование, slot), отклонять и решать продление (reject).
 */
export async function absenceAccess(viewer: Viewer, a: EmsAbsenceRow, given?: readonly string[]) {
  const actor = viewer.actor;
  const me = viewer.discordId;
  const none = {
    view: false,
    own: false,
    decide: false,
    reject: false,
    slot: null as AbsenceSlot | null,
    mine: [] as AbsenceSlot[],
  };
  if (!actor || !me) return none;
  const department = dep(a.department);
  const base = {
    object: "absences" as const,
    department,
    authorId: a.subjectId,
    subjectId: a.subjectId,
    author: authorOf(a),
  };
  const own = a.subjectId === me;
  const [view, approve] = await Promise.all([
    can(actor, { ...base, permission: "view" }),
    can(actor, { ...base, permission: "approve" }),
  ]);
  let slot: AbsenceSlot | null = null;
  let mine: AbsenceSlot[] = [];
  if (approve && needsTripleApproval(a, a.kind)) {
    mine = absenceSlotsOf(actor, department ? [department] : []);
    const taken =
      given ?? (await listEmsAbsenceApprovals(getDb(), [a.id])).map((x) => (x.actorId === me ? "*" : x.slot));
    // Своё согласование уже дано — второго нет.
    if (!taken.includes("*")) slot = mine.find((s) => !taken.includes(s)) ?? null;
  }
  const decide = approve && (!needsTripleApproval(a, a.kind) || a.status !== "pending" || slot !== null);
  // Отклонить (и решить продление) может любой рассматривающий, даже если его согласование уже не нужно.
  return { view: view || own, own, decide, reject: approve, slot, mine };
}

/** Кто рассматривает заявку: обычную — весь HAD; отпуск HighStaff — HighStaff HAD, куратор отдела, CD/DCD. */
export async function absenceReviewers(a: { department: string; highStaff: boolean; kind: string }) {
  const staff = await staffActors();
  const d = dep(a.department);
  const triple = needsTripleApproval(a, a.kind);
  return staff
    .filter(({ actor }) =>
      triple
        ? isHighStaffOf(actor, "HAD") || isChief(actor) || (!!d && holds(actor, "curator", d))
        : actor.departments.has("HAD"),
    )
    .map(({ m }) => m.discordId);
}

/** Карточка подающего: имя и Static с сайта, отдел (первый), ранг, HighStaff. */
export async function absenceProfile(viewer: Viewer) {
  const me = viewer.discordId;
  const actor = viewer.actor;
  if (!me || !actor) return null;
  const [details, ranks] = await Promise.all([listMemberDetails([me]), listEmsRanks(getDb())]);
  const d = details.get(me);
  return {
    subjectId: me,
    subjectName: d?.name || viewer.profile?.nick || me,
    staticId: d?.staticId ?? null,
    department: EMS_DEPARTMENTS.find((x) => actor.departments.has(x)) ?? "",
    rank: ranks.get(me) ?? null,
    highStaff: actor.highStaff,
  };
}
