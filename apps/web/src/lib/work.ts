import "server-only";

import {
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  emsCan,
  isChief,
  parseWorkRules,
  WORK_RULES_SCOPE,
  type WorkRules,
} from "@shelby/core/site";
import { type EmsWorkReportRow, type EmsWorkRequestRow, getEmsNorms } from "@shelby/db/site";
import { cache } from "react";
import { absenceProfile } from "./absences";
import { getDb } from "./db";
import { formatMsk } from "./format";
import { type EmployeeOption, employeeOptions, staffActors } from "./punishments";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Действующие настройки контроля работы (Ж4); не задавали — срок 2 часа, версия 0. */
export const currentWorkRules = cache(async (): Promise<{ version: number; rules: WorkRules }> => {
  const row = await getEmsNorms(getDb(), WORK_RULES_SCOPE);
  return { version: row?.version ?? 0, rules: parseWorkRules(row?.data) };
});

async function can(actor: EmsActor, request: Parameters<typeof emsCan>[1]) {
  return emsCan(actor, request, await getGrants()).allowed;
}

/**
 * Д6: открыта ли страница (view), видны ли все отчёты (all; иначе — где человек организатор или
 * инициатор), у сотрудников каких отделов можно запросить работу (request; "" — без отдела), настройки.
 */
export async function workRights(viewer: Viewer) {
  const a = viewer.actor;
  const me = viewer.discordId;
  if (!a || !me || !viewer.access.signedIn)
    return { view: false, all: false, request: [] as string[], configure: false };
  const [view, all, configure] = await Promise.all([
    can(a, { permission: "view", object: "work" }),
    can(a, { permission: "view_all", object: "work" }),
    can(a, { permission: "configure", object: "work", department: null }),
  ]);
  const request: string[] = [];
  // Не свой ID: «у себя» запрашивать нельзя, а правило create-own разрешило бы.
  for (const d of ["", ...EMS_DEPARTMENTS] as const)
    if (
      await can(a, {
        permission: "create",
        object: "work",
        department: (d || null) as EmsDepartment | null,
        subjectId: "0",
      })
    )
      request.push(d);
  return { view: view || all, all, request, configure };
}

/** У кого можно запросить работу: не у себя, не у руководства (№111), хоть один отдел (или «без отдела») разрешён. */
export async function requestableEmployees(viewer: Viewer): Promise<EmployeeOption[]> {
  const a = viewer.actor;
  const me = viewer.discordId;
  if (!a || !me || !viewer.access.signedIn) return [];
  const [staff, actors, grants] = await Promise.all([workEmployees(), staffActors(), getGrants()]);
  const actorById = new Map(actors.map(({ m, actor }) => [m.discordId, actor]));
  return staff.filter((e) => {
    const base = {
      permission: "create" as const,
      object: "work" as const,
      subjectId: e.discordId,
      subject: actorById.get(e.discordId) ?? null,
    };
    const departments = e.departments.length ? e.departments : [null];
    return (
      e.discordId !== me &&
      departments.some((department) => emsCan(a, { ...base, department }, grants).allowed)
    );
  });
}

/** Что можно с отчётом: смотреть, принять или отклонить, снять чужую бронь (CD/DCD, техадмин). */
export async function workReportAccess(viewer: Viewer, r: EmsWorkReportRow) {
  const a = viewer.actor;
  const me = viewer.discordId;
  if (!a || !me) return { view: false, own: false, decide: false, force: false };
  const base = {
    object: "work" as const,
    authorId: r.authorId,
    subjectId: r.authorId,
    organizerId: r.organizerId,
    createdAt: r.createdAt,
  };
  const own = r.authorId === me;
  const [all, view, decide] = await Promise.all([
    can(a, { permission: "view_all", object: "work" }),
    can(a, { ...base, permission: "view" }),
    can(a, { ...base, permission: "approve" }),
  ]);
  return { view: own || all || view, own, decide, force: decide && (isChief(a) || a.admin) };
}

/** Запрос: видит сотрудник, инициатор и те, кому видны все; отменяет открытый — инициатор и CD/DCD. */
export async function workRequestAccess(viewer: Viewer, r: EmsWorkRequestRow) {
  const a = viewer.actor;
  const me = viewer.discordId;
  if (!a || !me) return { view: false, cancel: false };
  const all = await can(a, { permission: "view_all", object: "work" });
  const mine = r.initiatorId === me;
  return {
    view: mine || all || r.subjectId === me,
    cancel: r.status === "open" && (mine || isChief(a) || a.admin),
  };
}

/** Карточка автора отчёта: имя, Static, отдел (первый), ранг. */
export async function workAuthor(viewer: Viewer) {
  const p = await absenceProfile(viewer);
  if (!p) return null;
  return {
    authorId: p.subjectId,
    authorName: p.subjectName,
    staticId: p.staticId,
    department: p.department,
    rank: p.rank,
  };
}

/** Сотрудники EMS для выбора организатора и того, у кого запрашивают работу. */
export const workEmployees = cache(async (): Promise<EmployeeOption[]> => employeeOptions());

/** «04.12 13:00 — 13:30 МСК»: период в одну строку. */
export function workPeriod(r: { periodFrom: Date; periodTo: Date }): string {
  const from = formatMsk(r.periodFrom);
  const to = formatMsk(r.periodTo);
  const sameDay = from.slice(0, 10) === to.slice(0, 10);
  return `${from} — ${sameDay ? to.slice(11) : to}`;
}
