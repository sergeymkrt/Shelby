import "server-only";

import {
  actionWeek,
  type EmsDepartment,
  EMS_DEPARTMENTS,
  emsCan,
  SUBMISSION_TAKE_TIMEOUT_MS,
  shiftActionWeek,
  weeklyReportWeek,
} from "@shelby/core/site";
import {
  countAbsentNow,
  countOpenReportsByDepartment,
  countPunishmentsByDepartment,
  getEmsMemberNames,
  getPremiumWeek,
  listApprovedWeeklies,
  listOverduePunishments,
  listPendingCalendarEvents,
  listPendingHighStaffAbsences,
  listStaleReportTakes,
} from "@shelby/db/site";
import { getDb } from "./db";
import { formatMsk, formatMskDay } from "./format";
import { staffActors } from "./punishments";
import { getGrants } from "./rights";
import { reviewTodo, type TodoGroup } from "./todo";
import type { Viewer } from "./viewer";

/** Панель руководства открыта CD, DCD и ACD (объект `management`). */
export async function canSeeManagement(viewer: Viewer): Promise<boolean> {
  const a = viewer.actor;
  return !!a && emsCan(a, { object: "management", permission: "view" }, await getGrants()).allowed;
}

/** Строка сводки: отдел или «Без отдела» (общие отчёты HighStaff, взыскания без отдела). */
export interface DepartmentSummary {
  department: EmsDepartment | "";
  staff: number;
  reportsPending: number;
  reportsTaken: number;
  weekliesApproved: number;
  punishmentsPending: number;
  punishmentsActive: number;
  punishmentsOverdue: number;
  absentNow: number;
}

export async function departmentSummary(now = new Date()): Promise<DepartmentSummary[]> {
  const db = getDb();
  const week = actionWeek(now);
  const [staff, reports, weeklies, punishments, absent] = await Promise.all([
    staffActors(),
    countOpenReportsByDepartment(db),
    listApprovedWeeklies(db, week),
    countPunishmentsByDepartment(db),
    countAbsentNow(db, now),
  ]);
  const rows = new Map<string, DepartmentSummary>(
    [...EMS_DEPARTMENTS, ""].map((d) => [
      d,
      {
        department: d as EmsDepartment | "",
        staff: 0,
        reportsPending: 0,
        reportsTaken: 0,
        weekliesApproved: 0,
        punishmentsPending: 0,
        punishmentsActive: 0,
        punishmentsOverdue: 0,
        absentNow: 0,
      },
    ]),
  );
  const row = (d: string) => rows.get(d) ?? rows.get("")!;
  for (const { actor } of staff) for (const d of actor.departments) row(d).staff++;
  for (const r of reports)
    if (r.status === "pending") row(r.department).reportsPending += Number(r.n);
    else row(r.department).reportsTaken += Number(r.n);
  for (const w of weeklies)
    if (weeklyReportWeek(w.submission.createdAt).key === week.key) row(w.department).weekliesApproved++;
  for (const p of punishments) {
    const r = row(p.department);
    r.punishmentsPending += p.pending;
    r.punishmentsActive += p.active;
    r.punishmentsOverdue += p.overdue;
  }
  for (const a of absent) row(a.department).absentNow += Number(a.n);
  const empty = rows.get("")!;
  const keep = Object.entries(empty).some(([k, v]) => k !== "department" && v);
  return [...rows.values()].filter((r) => r.department !== "" || keep);
}

export interface AttentionItem {
  key: string;
  group: string;
  title: string;
  note: string;
  link: string;
}

const GROUP_SHOWN = 20;

/**
 * «Требует внимания»: зависшие брони, просроченные отработки, отпуска HighStaff, события, премии и всё,
 * что ждёт решения (тот же список, что «Ждёт вас», плюс заявления, которые решают другие).
 */
export async function attentionItems(viewer: Viewer, now = new Date()): Promise<AttentionItem[]> {
  const db = getDb();
  const prev = shiftActionWeek(actionWeek(now), -1);
  const [stale, overdue, absences, events, premium, review] = await Promise.all([
    listStaleReportTakes(db, new Date(now.getTime() - SUBMISSION_TAKE_TIMEOUT_MS)),
    listOverduePunishments(db),
    listPendingHighStaffAbsences(db),
    listPendingCalendarEvents(db),
    getPremiumWeek(db, prev.key),
    reviewTodo(viewer, { visible: true, now }),
  ]);
  const names = await getEmsMemberNames(
    db,
    stale.flatMap((s) => (s.reviewerId ? [s.reviewerId] : [])),
  );
  const items: AttentionItem[] = [];
  for (const s of stale)
    items.push({
      key: `take-${s.id}`,
      group: "Бронь отчёта дольше 30 минут",
      title: `№${s.id} · ${s.title}${s.department ? ` (${s.department})` : ""}`,
      note: `взял ${s.reviewerId ? (names.get(s.reviewerId) ?? s.reviewerId) : "—"}${s.takenAt ? `, ${formatMsk(s.takenAt)}` : ""}`,
      link: `/ems/work/reports/${s.id}`,
    });
  for (const p of overdue)
    items.push({
      key: `pun-${p.id}`,
      group: "Просрочена отработка",
      title: `${p.subjectName}${p.department ? ` (${p.department})` : ""}`,
      note: p.overdueAt ? `с ${formatMsk(p.overdueAt)}` : "",
      link: `/ems/work/discipline/${p.id}`,
    });
  for (const a of absences)
    items.push({
      key: `abs-${a.id}`,
      group: "Отпуск HighStaff на согласовании",
      title: `${a.subjectName}${a.department ? ` (${a.department})` : ""}`,
      note: `${formatMskDay(a.startsAt)} — ${formatMskDay(a.endsAt)}`,
      link: `/ems/work/absences/${a.id}`,
    });
  for (const e of events)
    items.push({
      key: `ev-${e.id}`,
      group: "Событие на согласовании",
      title: e.title,
      note: `${e.authorName} · ${formatMsk(e.startsAt)}`,
      link: `/calendar/${e.id}`,
    });
  if (premium?.status !== "approved")
    items.push({
      key: "premiums",
      group: "Премии",
      title: `Премии недели ${formatMskDay(prev.start)} — ${formatMskDay(new Date(prev.end.getTime() - 1))} не утверждены`,
      note: "",
      link: `/ems/work/ratings?week=${prev.key}`,
    });
  // То, что уже есть выше (бронь, отпуск HighStaff, событие), второй раз не показываем.
  const listed = new Set(items.map((i) => i.link));
  for (const g of review) {
    const rest = g.items.filter((i) => !listed.has(i.link));
    for (const i of rest.slice(0, GROUP_SHOWN))
      items.push({ key: `${g.id}-${i.key}`, group: g.title, title: i.title, note: i.note, link: i.link });
    if (rest.length > GROUP_SHOWN)
      items.push({
        key: `${g.id}-more`,
        group: g.title,
        title: `Ещё ${rest.length - GROUP_SHOWN}`,
        note: "",
        link: g.href,
      });
  }
  return items;
}

/** «Требует внимания» для главной: группами и без того, что уже стоит в «Ждёт вас». */
export async function attentionGroups(
  viewer: Viewer,
  todo: readonly TodoGroup[],
  now = new Date(),
): Promise<TodoGroup[]> {
  const listed = new Set(todo.flatMap((g) => g.items.map((i) => i.link)));
  const shown = new Set(todo.map((g) => g.title));
  const groups = new Map<string, TodoGroup>();
  for (const i of await attentionItems(viewer, now)) {
    // «Ещё N» группы, которая уже есть в «Ждёт вас», тоже повтор.
    if (listed.has(i.link) || (i.key.endsWith("-more") && shown.has(i.group))) continue;
    const g = groups.get(i.group) ?? {
      id: i.group,
      title: i.group,
      href: "/ems/work/management",
      items: [],
    };
    g.items.push({ key: i.key, title: i.title, note: i.note, link: i.link });
    groups.set(i.group, g);
  }
  return [...groups.values()];
}

/** Служебный аудит: группы записей журнала (технические — роли сайта, тексты ✎, очередь — только в Ж6). */
export const SERVICE_AUDIT = {
  all: { label: "Всё", types: [] as string[] },
  staff: {
    label: "Кадры",
    types: ["rank", "staff_event", "staff_member", "vacancy", "qualification", "service_weeks"],
  },
  reports: { label: "Формы и отчёты", types: ["form", "submission", "norms"] },
  discipline: { label: "Дисциплина", types: ["punishment"] },
  work: {
    label: "Работа",
    types: ["duty", "psid_slot", "calendar_event", "briefing", "truancy", "truancy_route"],
  },
  ratings: { label: "Премии и доска почёта", types: ["premium_week", "honor"] },
  docs: { label: "Документы", types: ["doc", "doc_template", "charter", "prices", "kb", "license"] },
} as const;
export type ServiceAuditFilter = keyof typeof SERVICE_AUDIT;
export const SERVICE_AUDIT_TYPES: string[] = Object.values(SERVICE_AUDIT).flatMap((g) => g.types);
