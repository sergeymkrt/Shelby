import "server-only";

import {
  ABSENCE_RULES_SCOPE,
  ABSENCE_SLOTS,
  type AbsenceRules,
  type AbsenceSlot,
  absenceRoute,
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  emsCan,
  holds,
  isChief,
  isEmsDepartment,
  isHighStaffOf,
  givesAbsenceSlot,
  nextAbsenceSlot,
  parseAbsenceRules,
  wantsCurator,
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

/** Кто может дать согласование, кроме самого отпускника. */
async function slotHolders(a: { subjectId: string; department: string }, slot: AbsenceSlot) {
  const d = dep(a.department);
  return (await staffActors())
    .filter(({ m, actor }) => m.discordId !== a.subjectId && givesAbsenceSlot(actor, slot, d))
    .map(({ m }) => m.discordId);
}

/** Этапы согласования отпуска (№96) по должности автора сейчас; noCurator — куратора отдела нет. */
export async function absenceRouteOf(a: {
  subjectId: string;
  department: string;
  highStaff: boolean;
}): Promise<{ route: AbsenceSlot[]; noCurator: boolean }> {
  const author = (await staffActors()).find(({ m }) => m.discordId === a.subjectId)?.actor ?? authorOf(a);
  const open = new Set<AbsenceSlot>();
  for (const s of ABSENCE_SLOTS) if ((await slotHolders(a, s)).length) open.add(s);
  return {
    route: absenceRoute(author, (s) => open.has(s)),
    noCurator: wantsCurator(author) && !open.has("curator"),
  };
}

type Given = readonly { slot: string; actorId: string }[];

/**
 * Что можно с отсутствием: смотреть, решать (перерыв — одобрить или отклонить; отпуск — в свою очередь дать
 * согласование, slot), отклонять и решать продление (reject), отменить одобренный отпуск (revoke). route — этапы
 * согласования отпуска, stage — чья сейчас очередь. Продление решает последний этап, одним решением.
 */
export async function absenceAccess(viewer: Viewer, a: EmsAbsenceRow, approvals?: Given) {
  const actor = viewer.actor;
  const me = viewer.discordId;
  const none = {
    view: false,
    own: false,
    decide: false,
    reject: false,
    revoke: false,
    slot: null as AbsenceSlot | null,
    stage: null as AbsenceSlot | null,
    route: [] as AbsenceSlot[],
  };
  if (!actor || !me) return none;
  const department = dep(a.department);
  const base = {
    object: "absences" as const,
    department,
    authorId: a.subjectId,
    subjectId: a.subjectId,
    author: authorOf(a),
    absenceBreak: a.kind === "break",
  };
  const own = a.subjectId === me;
  const route = a.kind === "break" ? [] : (await absenceRouteOf(a)).route;
  const pending = route.length > 0 && a.status === "pending";
  const given = pending ? (approvals ?? (await listEmsAbsenceApprovals(getDb(), [a.id]))) : [];
  const stage = pending
    ? (nextAbsenceSlot(
        route,
        given.map((x) => x.slot),
      ) ?? route.at(-1)!)
    : null;
  const [view, approve, revoke] = await Promise.all([
    can(actor, { ...base, permission: "view" }),
    can(actor, { ...base, permission: "approve", absenceSlot: stage ?? route.at(-1) ?? null }),
    can(actor, { ...base, permission: "revoke" }),
  ]);
  const out = { ...none, view: view || own || approve || revoke, own, revoke, route };
  if (!stage) return { ...out, decide: approve, reject: approve };
  // За куратора CD/DCD и техадминистратор не согласуют.
  const turn = approve && (stage !== "curator" || givesAbsenceSlot(actor, stage, department));
  // Человек даёт одно согласование.
  const free = turn && !given.some((x) => x.actorId === me);
  return { ...out, decide: free, reject: turn, slot: free ? stage : null, stage };
}

/** Заявки, которые человек может решить сейчас. */
export async function decidableAbsences(viewer: Viewer, rows: EmsAbsenceRow[]) {
  const approvals = await listEmsAbsenceApprovals(
    getDb(),
    rows.map((r) => r.id),
  );
  const out: EmsAbsenceRow[] = [];
  for (const a of rows) {
    const access = await absenceAccess(
      viewer,
      a,
      approvals.filter((x) => x.absenceId === a.id),
    );
    if (a.status === "pending" ? access.decide : access.reject) out.push(a);
  }
  return out;
}

/**
 * Кому сообщить: перерыв — HAD (HighStaff — старшим); отпуск — кто даёт согласование slot (новая заявка —
 * первый этап, продление — последний).
 */
export async function absenceReviewers(
  a: { subjectId: string; department: string; highStaff: boolean; kind: string },
  slot: AbsenceSlot | "first" | "last" = "first",
) {
  const d = dep(a.department);
  if (a.kind === "break")
    return (await staffActors())
      .filter(({ actor }) =>
        // Перерыв HighStaff средний состав HAD не решает.
        a.highStaff
          ? isHighStaffOf(actor, "HAD") || isChief(actor) || (!!d && holds(actor, "curator", d))
          : actor.departments.has("HAD"),
      )
      .map(({ m }) => m.discordId);
  const { route } = await absenceRouteOf(a);
  return slotHolders(a, slot === "first" ? route[0]! : slot === "last" ? route.at(-1)! : slot);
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
