import "server-only";

import {
  ABSENCE_KIND_TITLE,
  type AbsenceKind,
  DUTY_KIND_TITLE,
  type DutyKind,
  EMS_DEPARTMENTS,
  EMS_POSITION_TITLE,
  type EmsActor,
  type EmsDepartment,
  type EmsPosition,
  emsCan,
  holds,
  isLeadership,
  isPunishmentOverdue,
  memberNickPrefix,
  planMemberRoles,
  positionTitlesOf,
  primaryDepartment,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_STATUS_TITLE,
  type PunishmentKind,
  type PunishmentStatus,
  resolveEmsActor,
  STAFF_EVENT_TITLE,
  type StaffEventKind,
  staffLevel,
  standingOf,
  SUBMISSION_STATUS_TITLE,
  type SubmissionStatus,
  type OutboxMessage,
} from "@shelby/core/site";
import {
  enqueueRoleChange,
  getEmsMember,
  getEmsMemberNames,
  getEmsMembersByIds,
  getEmsRank,
  lastRoleChange,
  listEmsAbsences,
  listEmsActions,
  listEmsDuties,
  listEmsMembersWithRoles,
  listEmsPunishments,
  listEmsRankHistory,
  listEmsRanks,
  listEmsRoles,
  listMyEmsSubmissions,
  listStaffEvents,
} from "@shelby/db/site";
import { getDb } from "./db";
import { readEnv } from "./env";
import { actorOf, submissionLink } from "./forms";
import { formatMsk } from "./format";
import { punishableEmployees } from "./punishments";
import { getGrants } from "./rights";
import { getRoleMap, type Viewer } from "./viewer";

const requestFor = (subject: EmsActor) => ({
  object: "staff" as const,
  staffMember: true,
  subject,
  subjectId: subject.discordId,
  department: primaryDepartment(subject),
});

/**
 * Открыть карточку: руководству — все, старшему составу — свой отдел (№95), HAD — все сотрудники (№111).
 * full — вся история, иначе только взыскания.
 */
async function canSeeMember(viewer: Viewer, subject: EmsActor, full = false): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  const permission = full ? "view_all" : "view";
  return emsCan(viewer.actor, { ...requestFor(subject), permission }, await getGrants()).allowed;
}

/** Почему отдел, должность и ранг в карточке не сменить; null — можно (№91). */
export async function memberEditDenied(viewer: Viewer, subject: EmsActor): Promise<string | null> {
  if (!viewer.actor || !viewer.access.signedIn) return "Войдите через Discord.";
  if (!subject.employee) return "Это не сотрудник EMS.";
  const d = emsCan(viewer.actor, { ...requestFor(subject), permission: "assign" }, await getGrants());
  return d.allowed ? null : d.reason;
}

const nameOf = (m: {
  firstName: string | null;
  lastName: string | null;
  serverNick: string | null;
  globalName: string | null;
  username: string;
}) => [m.firstName, m.lastName].filter(Boolean).join(" ") || m.serverNick || m.globalName || m.username;

export interface MemberRow {
  discordId: string;
  name: string;
  username: string;
  staticId: string | null;
  avatarUrl: string | null;
  employee: boolean;
  departments: EmsDepartment[];
  positions: string[];
  rank: number | null;
  joinedAt: Date | null;
}

/** Участники сервера EMS, которых человеку видно. */
export async function memberRows(viewer: Viewer): Promise<MemberRow[]> {
  const me = viewer.actor;
  if (!me || !viewer.access.signedIn) return [];
  const db = getDb();
  const [members, mappings, ranks, grants] = await Promise.all([
    listEmsMembersWithRoles(db),
    getRoleMap(),
    listEmsRanks(db),
    getGrants(),
  ]);
  const admins = readEnv().adminIds;
  const seen = members
    .map((m) =>
      resolveEmsActor({
        discordId: m.discordId,
        roleIds: m.roleIds,
        mappings,
        admin: admins.has(m.discordId),
      }),
    )
    .filter((s) => emsCan(me, { ...requestFor(s), permission: "view" }, grants).allowed);
  const rows = await getEmsMembersByIds(
    db,
    seen.map((s) => s.discordId),
  );
  const details = new Map(rows.map((m) => [m.discordId, m]));
  return seen
    .flatMap((s): MemberRow[] => {
      const m = details.get(s.discordId);
      if (!m) return [];
      return [
        {
          discordId: s.discordId,
          name: nameOf(m),
          username: m.username,
          staticId: m.staticId,
          avatarUrl: m.avatarUrl,
          employee: s.employee,
          departments: EMS_DEPARTMENTS.filter((d) => s.departments.has(d)),
          positions: positionTitlesOf(s),
          rank: ranks.get(s.discordId) ?? null,
          joinedAt: m.joinedAt,
        },
      ];
    })
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.name.localeCompare(b.name, "ru"));
}

export const MEMBER_HISTORY = {
  staff: "Кадры",
  discipline: "Взыскания",
  absences: "Отпуска",
  forms: "Заявления и отчёты",
  duty: "Дежурства",
  actions: "Служебные действия",
} as const;
export type MemberHistoryGroup = keyof typeof MEMBER_HISTORY;

export interface MemberEvent {
  key: string;
  at: Date;
  group: MemberHistoryGroup;
  text: string;
  /** Кто сделал: повысил, назначил, выдал. */
  by: string | null;
  link: string | null;
}

const ABSENCE_STATUS: Record<string, string> = {
  pending: " (на согласовании)",
  rejected: " (отклонено)",
  cancelled: " (отменено)",
};

/** Что у человека сейчас: действующие взыскания, отсутствие, последние отчёты. */
export interface MemberCurrent {
  punishments: { id: number; title: string; note: string; late: boolean }[];
  absences: { id: number; title: string; note: string }[];
  reports: { id: number; title: string; note: string; link: string }[];
}

const REPORTS_SHOWN = 3;

/** История человека: что с ним делали и что делал он, свежее сверху. */
async function memberHistory(
  viewer: Viewer,
  id: string,
): Promise<{ events: MemberEvent[]; current: MemberCurrent }> {
  const db = getDb();
  const now = Date.now();
  const [ranks, staff, punishments, absences, submissions, duties, actions] = await Promise.all([
    listEmsRankHistory(db, id, 100),
    listStaffEvents(db, { userId: id, limit: 100 }),
    // Взыскание без одобрения ещё не выдано (№97): проектов в истории нет.
    listEmsPunishments(db, { subjectId: id, statuses: ["active", "worked_off", "annulled"] }),
    listEmsAbsences(db, { subjectId: id }),
    listMyEmsSubmissions(db, id, { limit: 100 }),
    listEmsDuties(db, { userId: id, limit: 100 }),
    listEmsActions(db, id, { from: new Date(now - 365 * 86_400_000), to: new Date(now + 60_000) }, 200),
  ]);
  const authors = [
    ...ranks.map((r) => r.by),
    ...staff.map((e) => e.actorId),
    ...punishments.map((p) => p.authorId),
  ];
  const names = await getEmsMemberNames(
    db,
    authors.filter((x): x is string => !!x),
  );
  const by = (x: string | null) => (x ? (names.get(x) ?? x) : null);
  const leader = viewer.access.admin || (!!viewer.actor && isLeadership(viewer.actor));
  const place = (e: (typeof staff)[number]) =>
    e.kind === "transfer"
      ? `${e.departmentFrom || "—"} → ${e.departmentTo || "—"}`
      : e.position
        ? `${EMS_POSITION_TITLE[e.position as EmsPosition] ?? e.position} ${e.departmentTo}`
        : "из EMS";
  const events: MemberEvent[] = [
    ...ranks.map((r): MemberEvent => ({
      key: `rank${r.id}`,
      at: r.at,
      group: "staff",
      text: r.rankFrom === null ? `Выдан ранг ${r.rankTo}` : `Ранг ${r.rankFrom} → ${r.rankTo}`,
      by: by(r.by),
      link: r.auditUrl,
    })),
    ...staff.map((e): MemberEvent => ({
      key: `staff${e.id}`,
      at: e.createdAt,
      group: "staff",
      text: `${STAFF_EVENT_TITLE[e.kind as StaffEventKind] ?? e.kind}: ${place(e)}`,
      by: by(e.actorId),
      link: e.auditLink || null,
    })),
    ...punishments.map((p): MemberEvent => ({
      key: `pun${p.id}`,
      at: p.createdAt,
      group: "discipline",
      text: `${PUNISHMENT_KIND_TITLE[p.kind as PunishmentKind] ?? p.kind} — ${(PUNISHMENT_STATUS_TITLE[p.status as PunishmentStatus] ?? p.status).toLowerCase()}`,
      by: by(p.authorId),
      link: `/ems/work/discipline/${p.id}`,
    })),
    ...absences.map((a): MemberEvent => ({
      key: `abs${a.id}`,
      at: a.startsAt,
      group: "absences",
      text: `${ABSENCE_KIND_TITLE[a.kind as AbsenceKind] ?? a.kind}: ${formatMsk(a.startsAt)} — ${formatMsk(a.endsAt)}${ABSENCE_STATUS[a.status] ?? ""}`,
      by: null,
      link: `/ems/work/absences/${a.id}`,
    })),
    // Анонимные — никому; личные заявления (жалобы, кадровые) — только руководству.
    ...submissions
      .filter(({ form }) => !form.anonymous && (leader || form.rightsObject === "reports"))
      .map(({ submission: s, form }): MemberEvent => ({
        key: `sub${s.id}`,
        at: s.createdAt,
        group: "forms",
        text: `${form.title} №${s.id} — ${(SUBMISSION_STATUS_TITLE[s.status as SubmissionStatus] ?? s.status).toLowerCase()}`,
        by: null,
        link: submissionLink(s.token),
      })),
    ...duties.map((d): MemberEvent => ({
      key: `duty${d.id}`,
      at: d.startedAt,
      group: "duty",
      text: `Дежурство: ${DUTY_KIND_TITLE[d.kind as DutyKind] ?? d.kind}, ${d.endedAt ? `до ${formatMsk(d.endedAt)}` : "идёт"}`,
      by: null,
      link: null,
    })),
    ...actions
      .filter((x) => !x.cancelledAt)
      .map((x): MemberEvent => ({
        key: `act${x.id}`,
        at: x.at,
        group: "actions",
        text: x.summary,
        by: null,
        link: x.link,
      })),
  ];
  const current: MemberCurrent = {
    punishments: punishments
      .filter((p) => p.status === "active")
      .map((p) => ({
        id: p.id,
        title: PUNISHMENT_KIND_TITLE[p.kind as PunishmentKind] ?? p.kind,
        note: p.dueAt ? `отработать до ${formatMsk(p.dueAt)}` : "",
        late: isPunishmentOverdue(p, new Date(now)),
      })),
    absences: absences
      .filter((a) => a.status === "approved" && a.startsAt.getTime() <= now && a.endsAt.getTime() > now)
      .map((a) => ({
        id: a.id,
        title: ABSENCE_KIND_TITLE[a.kind as AbsenceKind] ?? a.kind,
        note: `до ${formatMsk(a.endsAt)}`,
      })),
    reports: submissions
      .filter(({ form }) => !form.anonymous && form.rightsObject === "reports")
      .sort((a, b) => b.submission.createdAt.getTime() - a.submission.createdAt.getTime())
      .slice(0, REPORTS_SHOWN)
      .map(({ submission: s, form }) => ({
        id: s.id,
        title: `${form.title} №${s.id}`,
        note: `${(SUBMISSION_STATUS_TITLE[s.status as SubmissionStatus] ?? s.status).toLowerCase()} · ${formatMsk(s.createdAt)}`,
        link: submissionLink(s.token),
      })),
  };
  return { events: events.sort((a, b) => b.at.getTime() - a.at.getTime()), current };
}

/** Что выдать и снять в Discord руками: названия ролей и префикс ника. */
export interface RoleTask {
  id: number;
  add: string[];
  remove: string[];
  nickPrefix: string | null;
}

function roleTask(id: number, payload: string, roles: { roleId: string; name: string }[]): RoleTask | null {
  let change: OutboxMessage["roles"];
  try {
    change = (JSON.parse(payload) as OutboxMessage).roles;
  } catch {
    return null;
  }
  if (!change) return null;
  const name = new Map(roles.map((r) => [r.roleId, r.name]));
  const named = (ids: string[]) => ids.map((r) => name.get(r) ?? r);
  return { id, add: named(change.add), remove: named(change.remove), nickPrefix: change.nickPrefix ?? null };
}

/** Карточка сотрудника; null — такого нет или смотреть нельзя. */
export async function memberCard(viewer: Viewer, id: string) {
  if (!/^\d{1,20}$/.test(id)) return null;
  const db = getDb();
  const [member, subject] = await Promise.all([getEmsMember(db, id), actorOf(id)]);
  if (!member || !subject || !(await canSeeMember(viewer, subject))) return null;
  const [full, rank, all, denied, change, punishable, roles] = await Promise.all([
    canSeeMember(viewer, subject, true),
    getEmsRank(db, id),
    memberHistory(viewer, id),
    memberEditDenied(viewer, subject),
    lastRoleChange(db, id),
    punishableEmployees(viewer),
    listEmsRoles(db),
  ]);
  const history = full
    ? all
    : {
        events: all.events.filter((e) => e.group === "discipline"),
        current: { punishments: all.current.punishments, absences: [], reports: [] },
      };
  const department = primaryDepartment(subject);
  return {
    member,
    /** Видна вся карточка, а не только взыскания (№111). */
    full,
    name: nameOf(member),
    employee: subject.employee,
    departments: EMS_DEPARTMENTS.filter((d) => subject.departments.has(d)),
    positions: positionTitlesOf(subject),
    place: { department, standing: standingOf(subject, department), rank },
    editable: denied === null && member.leftAt === null,
    roleChange: change?.status === "pending" ? roleTask(change.id, change.payload, roles) : null,
    history: history.events,
    current: history.current,
    punishable: punishable.some((e) => e.discordId === id),
  };
}

/**
 * Роли Discord после назначения или снятия в Д5; null — сайт записал, что выдать и снять (выдают руками по
 * карточке сотрудника), строка — почему нет. Чужую должность и
 * вышестоящего так не тронуть: право назначить такого права не даёт.
 */
export async function appointRoles(
  viewer: Viewer,
  e: { kind: "appoint" | "remove"; userId: string; department: EmsDepartment; position: EmsPosition },
): Promise<string | null> {
  const manual = (why: string) => `Роли в Discord поправьте вручную: ${why}`;
  const a = viewer.actor;
  const subject = await actorOf(e.userId);
  if (!a || !subject?.employee) return manual("это не сотрудник EMS.");
  if (e.kind === "remove" && !holds(subject, e.position, e.department))
    return "Роли этой должности и так нет.";
  if ((await memberEditDenied(viewer, subject)) !== null) {
    if (!subject.departments.has(e.department) || subject.departments.size > 1)
      return manual("сотрудник не в этом отделе.");
    if (staffLevel(subject) >= staffLevel(a, e.department))
      return manual("сотрудник не ниже вас по должности.");
  }
  const grants = await getGrants();
  for (const [department, set] of subject.positions)
    for (const position of set) {
      if (e.kind === "appoint" && department === e.department && position === e.position) continue;
      const r = emsCan(
        a,
        { permission: "revoke", object: "staff", department, position, subjectId: e.userId },
        grants,
      );
      if (!r.allowed)
        return manual(`у сотрудника есть должность ${EMS_POSITION_TITLE[position]} ${department}.`);
    }
  const department = e.kind === "appoint" ? e.department : (primaryDepartment(subject) ?? e.department);
  const standing = e.kind === "appoint" ? e.position : "none";
  const plan = planMemberRoles({
    roleIds: subject.roleIds,
    mappings: await getRoleMap(),
    department,
    standing,
  });
  if (typeof plan === "string") return plan;
  await enqueueRoleChange(getDb(), e.userId, {
    ...plan,
    reason: `Сайт EMS: ${viewer.profile?.nick ?? a.discordId}`,
    nickPrefix: memberNickPrefix(subject, department, standing),
  });
  return null;
}
