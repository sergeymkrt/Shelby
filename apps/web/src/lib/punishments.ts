import "server-only";

import {
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  emsCan,
  isEmsDepartment,
  isHighStaffOf,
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
    decide: false,
    cancel: false,
    workoff: false,
    appeal: false,
  };
  if (!a || !me) return none;
  const department = dep(p.department);
  const base = { object: "punishments" as const, department, authorId: p.authorId, subjectId: p.subjectId };
  const own = p.subjectId === me;
  // Ушедший с сервера свои проекты больше не ведёт.
  const author = p.authorId === me && (a.employee || a.admin);
  const [view, decide, cancel, workoff, appeal] = await Promise.all([
    can(a, { ...base, permission: "view" }),
    can(a, { ...base, permission: "approve" }),
    can(a, { ...base, permission: "revoke" }),
    // Отработку рассматривает HighStaff HAD — может и автор взыскания; самому себе — нельзя.
    can(a, { ...base, authorId: null, permission: "review" }),
    // Обжалование — не автор взыскания (жёсткий запрет «своё»).
    can(a, { ...base, permission: "review" }),
  ]);
  return { view: view || own || author, own, author, decide, cancel, workoff, appeal };
}

export interface EmployeeOption {
  discordId: string;
  name: string;
  staticId: string | null;
  departments: EmsDepartment[];
  rank: number | null;
  track: PunishmentTrack;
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

/** Кому сообщить о новом проекте, отработке и обжаловании: HighStaff HAD. */
export async function hadHighStaffIds(): Promise<string[]> {
  return (await staffActors()).filter(({ actor }) => isHighStaffOf(actor, "HAD")).map(({ m }) => m.discordId);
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
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name, "ru"));
}
