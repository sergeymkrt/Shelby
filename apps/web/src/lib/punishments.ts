import "server-only";

import {
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  emsCan,
  holds,
  isChief,
  isEmsDepartment,
  isLeadership,
  isSeniorOf,
  isSeniorSubject,
  PUNISHMENT_RULES_SCOPE,
  type PunishmentRules,
  type PunishmentTrack,
  parsePunishmentRules,
  punishmentTrack,
  resolveEmsActor,
} from "@shelby/core/site";
import { type EmsPunishmentRow, getEmsNorms, listEmsMembersWithRoles, listEmsRanks } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { readEnv } from "./env";
import { listMemberDetails } from "./public-ems";
import { getGrants } from "./rights";
import { getRoleMap, type Viewer } from "./viewer";

/** Действующие настройки взысканий (Ж4); не задавали — по умолчанию (3/3, 2/2, 48/72 ч), версия 0. */
export const currentPunishmentRules = cache(
  async (): Promise<{ version: number; rules: PunishmentRules }> => {
    const row = await getEmsNorms(getDb(), PUNISHMENT_RULES_SCOPE);
    return { version: row?.version ?? 0, rules: parsePunishmentRules(row?.data) };
  },
);

/** Отдел взыскания для прав: "" — без отдела (общий). */
const dep = (d: string): EmsDepartment | null => (isEmsDepartment(d) ? d : null);
const DEPARTMENTS: readonly ("" | EmsDepartment)[] = ["", ...EMS_DEPARTMENTS];

async function can(actor: EmsActor, request: Parameters<typeof emsCan>[1]) {
  return emsCan(actor, request, await getGrants()).allowed;
}

/**
 * Что человек может в разделе взысканий вообще: видеть реестр (каких отделов), создавать проект,
 * выдавать сразу. undefined в `view` — все отделы.
 */
export async function disciplineRights(viewer: Viewer) {
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn)
    return {
      view: [] as string[],
      all: false,
      create: [] as string[],
      issue: [] as string[],
      configure: false,
    };
  const check = async (permission: "view" | "create" | "assign") => {
    const out: string[] = [];
    for (const d of DEPARTMENTS)
      if (await can(a, { permission, object: "punishments", department: dep(d) })) out.push(d);
    return out;
  };
  const [view, create, issue, configure] = await Promise.all([
    check("view"),
    check("create"),
    check("assign"),
    can(a, { permission: "configure", object: "punishments", department: null }),
  ]);
  return { view, all: view.length === DEPARTMENTS.length, create, issue, configure };
}

/** Видимые отделы реестра: все — undefined (без фильтра). */
export async function visibleDepartments(viewer: Viewer): Promise<string[] | undefined> {
  const r = await disciplineRights(viewer);
  return r.all ? undefined : r.view;
}

/** Что можно с конкретным взысканием. */
export async function punishmentAccess(viewer: Viewer, p: EmsPunishmentRow) {
  const a = viewer.actor;
  const me = viewer.discordId;
  const none = {
    view: false,
    own: false,
    author: false,
    senior: false,
    decide: false,
    cancel: false,
    workoff: false,
    appeal: false,
  };
  if (!a || !me) return none;
  const department = dep(p.department);
  const base = {
    object: "punishments" as const,
    department,
    authorId: p.authorId,
    subjectId: p.subjectId,
    // Выговор за неявку на брифинг (№119): одобряет любой старший состав HAD и руководство.
    fromBriefing: p.briefingId !== null,
    // Выговор по проверке на прогулы: одобряют Dep Head, Head, куратор HAD и руководство, даже свой.
    fromTruancy: p.truancyCheckId !== null,
  };
  const own = p.subjectId === me;
  const senior = await isSeniorRow(p);
  // Ушедший с сервера свои проекты больше не ведёт.
  const author = p.authorId === me && (a.employee || a.admin);
  const [view, decide, cancel, workoff, appeal] = await Promise.all([
    can(a, { ...base, permission: "view" }),
    can(a, { ...base, permission: "approve", seniorSubject: senior }),
    can(a, { ...base, permission: "revoke" }),
    // Отработку рассматривает HighStaff HAD — может и автор взыскания; самому себе — нельзя.
    can(a, { ...base, authorId: null, permission: "review" }),
    // Обжалование — не автор взыскания (жёсткий запрет «своё»), кроме куратора HAD (№105).
    can(a, { ...base, permission: "review" }),
  ]);
  return { view: view || own || author, own, author, senior, decide, cancel, workoff, appeal };
}

export interface EmployeeOption {
  discordId: string;
  name: string;
  staticId: string | null;
  departments: EmsDepartment[];
  rank: number | null;
  track: PunishmentTrack;
  /** Старший состав: взыскание решают CD/DCD. */
  senior: boolean;
  /** Руководство (CD, DCD, ACD): взысканий и запросов работы нет (№111). */
  leader: boolean;
}

/** Сотрудники EMS (роль «Сотрудник EMS») с их правами — один раз на запрос. */
export const staffActors = cache(async () => {
  const [members, mappings] = await Promise.all([listEmsMembersWithRoles(getDb()), getRoleMap()]);
  const admins = readEnv().adminIds;
  return members
    .map((m) => ({
      m,
      actor: resolveEmsActor({
        discordId: m.discordId,
        roleIds: m.roleIds,
        mappings,
        admin: admins.has(m.discordId),
      }),
    }))
    .filter(({ actor }) => actor.employee);
});

/** Взыскание старшему составу: по ролям сейчас, у ушедшего — по категории в записи. */
async function isSeniorRow(p: { subjectId: string | null; track: string }): Promise<boolean> {
  const found = (await staffActors()).find(({ m }) => m.discordId === p.subjectId);
  if (!found) return p.track === "senior";
  return isSeniorSubject(found.actor, (await listEmsRanks(getDb())).get(found.m.discordId) ?? null);
}

/** Не привязан к своему отделу: HAD, ACD, CD/DCD, техадминистратор (кому именно — решает `emsCan`). Остальные — только сотрудникам своего отдела. */
const punishesAnyone = (a: EmsActor) =>
  a.admin || isChief(a) || a.acd || a.departments.has("HAD") || isSeniorOf(a, "HAD");

/**
 * Почему этому сотруднику нельзя создать проект (create) или выдать сразу (assign); null — можно
 * (решено 2026-12-08).
 */
export async function punishDenied(
  viewer: Viewer,
  permission: "create" | "assign",
  department: string,
  subject: Pick<EmployeeOption, "discordId" | "departments" | "senior">,
): Promise<string | null> {
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn) return "Войдите через Discord.";
  if (!punishesAnyone(a) && !subject.departments.some((d) => d === department))
    return "Взыскание — только сотруднику своего отдела.";
  const request = {
    permission,
    object: "punishments" as const,
    department: dep(department),
    subjectId: subject.discordId,
    seniorSubject: subject.senior,
    subject: (await staffActors()).find(({ m }) => m.discordId === subject.discordId)?.actor ?? null,
  };
  const decision = emsCan(a, request, await getGrants());
  if (decision.allowed) return null;
  if (decision.by === "hard") return decision.reason;
  if (subject.senior)
    return permission === "assign"
      ? "Старшему составу — только после одобрения CD/DCD: отправьте на одобрение."
      : "Взыскание этому сотруднику создаёт вышестоящий или старший состав HAD.";
  return permission === "assign"
    ? "Выдать сразу в этом отделе вы не можете — отправьте на одобрение."
    : "Создать взыскание в этом отделе вы не можете.";
}

/** Кого показать в форме: кому человек может создать взыскание (№97). */
export async function punishableEmployees(viewer: Viewer): Promise<EmployeeOption[]> {
  if (!viewer.actor) return [];
  const out: EmployeeOption[] = [];
  for (const e of await employeeOptions()) {
    if (e.discordId === viewer.discordId) continue;
    for (const d of e.departments.length ? e.departments : [""])
      if ((await punishDenied(viewer, "create", d, e)) === null) {
        out.push(e);
        break;
      }
  }
  return out;
}

/** Может ли выдать старшему составу сразу: CD/DCD и техадминистратор. */
export const issuesToSenior = (viewer: Viewer) =>
  !!viewer.actor && (viewer.actor.admin || isChief(viewer.actor));

/** Кому сообщить о проекте: обычное — HighStaff HAD, старшему составу — CD/DCD. */
export async function projectReviewerIds(senior: boolean): Promise<string[]> {
  if (!senior) return hadHighStaffIds();
  return (await staffActors()).filter(({ actor }) => isChief(actor)).map(({ m }) => m.discordId);
}

/** Старший состав HAD (№97): проекты, отработки и обжалования. */
export async function hadHighStaffIds(): Promise<string[]> {
  return (await staffActors()).filter(({ actor }) => isSeniorOf(actor, "HAD")).map(({ m }) => m.discordId);
}

/** Кому сообщить об обжаловании: старший состав HAD; автору взыскания — только куратору HAD (№105). */
export async function appealReviewerIds(authorId: string): Promise<string[]> {
  return (await staffActors())
    .filter(
      ({ m, actor }) =>
        isSeniorOf(actor, "HAD") && (m.discordId !== authorId || holds(actor, "curator", "HAD")),
    )
    .map(({ m }) => m.discordId);
}

/** Сотрудники EMS для выбора в форме взыскания: имя, Static, отделы, ранговая категория. */
export async function employeeOptions(): Promise<EmployeeOption[]> {
  const [staff, ranks] = await Promise.all([staffActors(), listEmsRanks(getDb())]);
  const details = await listMemberDetails(staff.map(({ m }) => m.discordId));
  return staff
    .map(({ m, actor }) => {
      const d = details.get(m.discordId);
      const rank = ranks.get(m.discordId) ?? null;
      return {
        discordId: m.discordId,
        name: d?.name || m.name,
        staticId: d?.staticId ?? null,
        departments: EMS_DEPARTMENTS.filter((x) => actor.departments.has(x)),
        rank,
        track: punishmentTrack(actor, rank),
        senior: isSeniorSubject(actor, rank),
        leader: isLeadership(actor),
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name, "ru"));
}
