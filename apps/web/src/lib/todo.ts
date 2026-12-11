import "server-only";

import {
  ABSENCE_KIND_TITLE,
  type AbsenceKind,
  briefingPhase,
  canRequest,
  type EmsActor,
  emsCan,
  isBriefingOverrun,
  isChief,
  isPunishmentOverdue,
  isTakeStale,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_REQUEST_TITLE,
  type PunishmentKind,
  type PunishmentRequestKind,
  isSeniorWeekly,
  weeklyState,
  weeklyTerms,
  truancyPhase,
  workRequestPhase,
} from "@shelby/core/site";
import {
  listEmsAbsences,
  listEmsBriefings,
  listEmsExams,
  listEmsPunishmentRequests,
  listEmsPunishments,
  listEmsWorkReports,
  listEmsWorkRequests,
  listMyEmsSubmissions,
  listOpenEmsSubmissions,
  listPendingCalendarEvents,
  listPendingPunishmentRequests,
  listMyTruancyChecks,
  listTruancyForReview,
} from "@shelby/db/site";
import { cache } from "react";
import { decidableAbsences } from "./absences";
import { calendarAccess } from "./calendar";
import { getDb } from "./db";
import { examAccess, examRights } from "./exams";
import { formatMsk, formatMskDay } from "./format";
import { actorOf, formRequest, staffKindOf, staffRequestOf, submissionLink } from "./forms";
import { personnelView } from "./personnel";
import { punishmentAccess } from "./punishments";
import type { WeeklyChoice } from "./ranks";
import { briefingRights } from "./briefings";
import { canDecideTruancy, truancyRights } from "./truancy";
import { getGrants } from "./rights";
import { getViewer, type Viewer } from "./viewer";
import { workReportAccess } from "./work";

export interface TodoItem {
  key: string;
  title: string;
  note: string;
  link: string;
  /** Срок прошёл. */
  late?: boolean;
}

export interface TodoGroup {
  id: string;
  title: string;
  /** Весь список — куда ведёт «Ещё N». */
  href: string;
  items: TodoItem[];
}

const filled = (groups: TodoGroup[]) => groups.filter((g) => g.items.length > 0);
const dept = (d: string | null) => (d ? ` (${d})` : "");

/** Дела самого сотрудника: вернули заявление, недельник, отработка, запрос о работе. */
export async function ownTodo(
  viewer: Viewer,
  weekly: readonly WeeklyChoice[],
  now = new Date(),
): Promise<TodoGroup[]> {
  const me = viewer.discordId;
  if (!me || !viewer.actor) return [];
  const db = getDb();
  const [submissions, punishments, requests] = await Promise.all([
    listMyEmsSubmissions(db, me),
    listEmsPunishments(db, { subjectId: me, statuses: ["active"] }),
    listEmsWorkRequests(db, { subjectId: me, phase: "waiting" }),
  ]);
  const items: TodoItem[] = [];

  for (const r of requests) {
    const late = workRequestPhase(r, now) === "overdue";
    // Отчёт после брифинга со сроком в прошлом не принимают — и не ждут (№132).
    if (late && r.briefingId !== null) continue;
    items.push({
      key: `work-${r.id}`,
      title:
        r.briefingId === null
          ? `Ответить на запрос о работе №${r.id}`
          : `Отчёт после брифинга №${r.briefingId}`,
      note: late ? `срок истёк ${formatMsk(r.dueAt)}` : `до ${formatMsk(r.dueAt)}`,
      link: "/ems/me/work",
      late,
    });
  }
  for (const p of punishments) {
    if (canRequest(p, "workoff")) continue;
    // Отработку уже отправил — ждём не его.
    const sent = await listEmsPunishmentRequests(db, p.id);
    if (sent.some((r) => r.kind === "workoff" && r.status === "pending")) continue;
    const late = isPunishmentOverdue(p, now);
    items.push({
      key: `pun-${p.id}`,
      title: `Отработать взыскание №${p.id}`,
      note: p.dueAt ? (late ? `срок истёк ${formatMsk(p.dueAt)}` : `до ${formatMsk(p.dueAt)}`) : "",
      link: "/ems/me/discipline",
      late,
    });
  }
  for (const { submission: s, form } of submissions)
    if (s.status === "revision")
      items.push({
        key: `rev-${s.id}`,
        title: `Доработать: ${form.title} №${s.id}`,
        note: "вернули на доработку",
        link: submissionLink(s.token),
      });
  // В окне недельника; у старшего состава — и в «Поздно» до конца воскресенья (№127).
  for (const w of weekly) {
    if (!w.form) continue;
    const state = weeklyState(w.department, now);
    if (state !== "open" && !(state === "late" && isSeniorWeekly(w.department))) continue;
    const t = weeklyTerms(w.department, now);
    const done = submissions.some(
      ({ submission: s, form }) =>
        form.slug === w.form!.slug &&
        s.createdAt >= t.start &&
        s.status !== "withdrawn" &&
        s.status !== "rejected",
    );
    if (!done)
      items.push({
        key: `weekly-${w.department}`,
        title: `Сдать: ${w.title}`,
        note:
          state === "late"
            ? `срок прошёл ${formatMsk(t.due)}, «Поздно» до ${formatMsk(new Date(t.close.getTime() - 60_000))}`
            : `до ${formatMsk(new Date(t.due.getTime() - 60_000))}`,
        link: `/ems/forms/${w.form.slug}`,
        late: state === "late",
      });
  }
  return filled([{ id: "own", title: "Ваши дела", href: "/ems/me/applications", items }]);
}

/**
 * Заявки всех форм, по которым пора действовать: ждут, чужая бронь истекла или взял сам. Право
 * рассматривать — по каждой строке; `visible` — и те, что человек только видит (панель руководства).
 */
async function submissionTodo(viewer: Viewer, visible: boolean): Promise<TodoGroup[]> {
  const a = viewer.actor!;
  const [rows, grants] = await Promise.all([listOpenEmsSubmissions(getDb()), getGrants()]);
  const authors = new Map<string, EmsActor | null>();
  const reports: TodoItem[] = [];
  const staff: TodoItem[] = [];
  const help: TodoItem[] = [];
  const other: TodoItem[] = [];
  for (const { submission: s, form } of rows) {
    const mine = s.reviewerId !== null && s.reviewerId === viewer.discordId;
    if (s.status === "taken" && !mine && !isTakeStale(s.takenAt)) continue;
    if (s.authorId === viewer.discordId && !visible && !isChief(a)) continue;
    if (!authors.has(s.authorId)) authors.set(s.authorId, await actorOf(s.authorId));
    const can = (permission: "review" | "view") =>
      emsCan(
        a,
        formRequest(form, permission, {
          authorId: s.authorId,
          author: authors.get(s.authorId) ?? null,
          createdAt: s.createdAt,
          ...staffRequestOf(form, s),
        }),
        grants,
      ).allowed;
    if (!can("review") && !(visible && can("view"))) continue;
    const isReport = form.rightsObject === "reports";
    const isHelp = staffKindOf(form) === "hs_help";
    const isStaff = staffKindOf(form) !== null && !isHelp;
    const name = form.anonymous && !viewer.access.admin ? "" : (s.authorName ?? "");
    (isReport ? reports : isHelp ? help : isStaff ? staff : other).push({
      key: `sub-${s.id}`,
      title: `${form.title} №${s.id}`,
      note: [
        name,
        isHelp && s.subjectName ? `помог: ${s.subjectName}` : "",
        isStaff && s.department ? `→ ${s.department}` : "",
        mine && s.status === "taken" ? "взято вами" : `с ${formatMsk(s.createdAt)}`,
      ]
        .filter(Boolean)
        .join(" · "),
      link: isReport ? `/ems/work/reports/${s.id}` : submissionLink(s.token),
    });
  }
  return [
    { id: "reports", title: "Отчёты на проверку", href: "/ems/work/reports", items: reports },
    { id: "staff", title: "Кадровые заявления", href: "/ems/work/personnel", items: staff },
    { id: "help", title: "Помощь старшего состава", href: "/ems/work/management", items: help },
    { id: "forms", title: "Другие заявления", href: other[0]?.link ?? "/ems/forms", items: other },
  ];
}

async function punishmentTodo(viewer: Viewer): Promise<TodoGroup> {
  const db = getDb();
  const [pending, requests] = await Promise.all([
    listEmsPunishments(db, { statuses: ["pending"], limit: 200 }),
    listPendingPunishmentRequests(db),
  ]);
  const items: TodoItem[] = [];
  for (const p of [...pending].reverse())
    if ((await punishmentAccess(viewer, p)).decide)
      items.push({
        key: `pun-${p.id}`,
        title: `${PUNISHMENT_KIND_TITLE[p.kind as PunishmentKind] ?? p.kind}: ${p.subjectName}`,
        note: `проект №${p.id}${dept(p.department)}`,
        link: `/ems/work/discipline/${p.id}`,
      });
  for (const { request: r, punishment: p } of requests) {
    const access = await punishmentAccess(viewer, p);
    if (r.kind === "appeal" ? access.appeal : access.workoff)
      items.push({
        key: `req-${r.id}`,
        title: `${PUNISHMENT_REQUEST_TITLE[r.kind as PunishmentRequestKind] ?? r.kind}: ${p.subjectName}`,
        note: `взыскание №${p.id}${dept(p.department)}`,
        link: `/ems/work/discipline/${p.id}`,
      });
  }
  return { id: "punishments", title: "Взыскания", href: "/ems/work/discipline", items };
}

async function absenceTodo(viewer: Viewer): Promise<TodoGroup> {
  const db = getDb();
  const [pending, extensions] = await Promise.all([
    listEmsAbsences(db, { phase: "pending", limit: 200 }),
    listEmsAbsences(db, { extension: true, limit: 200 }),
  ]);
  const rows = await decidableAbsences(viewer, [...pending, ...extensions]);
  return {
    id: "absences",
    title: "Отпуска и перерывы",
    href: "/ems/work/absences",
    items: rows.reverse().map((x) => ({
      key: `abs-${x.id}`,
      title: `${x.status === "pending" ? "" : "Продление: "}${
        ABSENCE_KIND_TITLE[x.kind as AbsenceKind] ?? x.kind
      } — ${x.subjectName}`,
      note:
        x.kind === "break"
          ? `с ${formatMsk(x.startsAt)}`
          : `${formatMskDay(x.startsAt)} — ${formatMskDay(x.pendingEndsAt ?? x.endsAt)}`,
      link: `/ems/work/absences/${x.id}`,
    })),
  };
}

async function workTodo(viewer: Viewer): Promise<TodoGroup> {
  const items: TodoItem[] = [];
  const rows = await listEmsWorkReports(getDb(), { status: "pending", limit: 200 });
  for (const r of rows.reverse()) {
    const held = r.takenBy && r.takenBy !== viewer.discordId && !isTakeStale(r.takenAt);
    if (held || !(await workReportAccess(viewer, r)).decide) continue;
    items.push({
      key: `wr-${r.id}`,
      title: `${r.kind === "request" ? "Проделанная работа" : "Брифинг"}: ${r.authorName}`,
      note: `№${r.id} · с ${formatMsk(r.createdAt)}`,
      link: `/ems/work/control/${r.id}`,
    });
  }
  return { id: "work", title: "Отчёты о работе", href: "/ems/work/control", items };
}

/** Экзамены: без экзаменатора, взятые мной без времени и прошедшие без результата. */
async function examTodo(viewer: Viewer, now: Date): Promise<TodoGroup> {
  const items: TodoItem[] = [];
  const { conduct } = await examRights(viewer);
  const rows = conduct.length
    ? await listEmsExams(getDb(), { departments: conduct, tab: "open", limit: 200 })
    : [];
  for (const e of rows) {
    if (e.status === "scheduled" && e.scheduledAt && e.scheduledAt > now) continue;
    if (!(await examAccess(viewer, e)).conduct) continue;
    items.push({
      key: `ex-${e.id}`,
      title: `${e.examTitle}: ${e.subjectName}`,
      note:
        e.status === "scheduled"
          ? "внесите результат"
          : e.examinerId
            ? "назначьте время"
            : "нет экзаменатора",
      link: `/ems/exams/${e.id}`,
    });
  }
  return { id: "exams", title: "Экзамены и лекции", href: "/ems/work/exams", items };
}

async function eventTodo(viewer: Viewer): Promise<TodoGroup> {
  const items: TodoItem[] = [];
  for (const e of await listPendingCalendarEvents(getDb()))
    if (e.authorId !== viewer.discordId && (await calendarAccess(viewer, e)).decide)
      items.push({
        key: `ev-${e.id}`,
        title: e.title,
        note: `${e.authorName} · ${formatMsk(e.startsAt)}`,
        link: `/calendar/${e.id}`,
      });
  return { id: "events", title: "События на согласовании", href: "/calendar", items };
}

/**
 * Брифинги (№119): ждут согласования (старший состав HAD, руководство); свои идущие — завершить.
 */
async function briefingTodo(viewer: Viewer, now: Date): Promise<TodoGroup> {
  const me = viewer.discordId!;
  const rights = briefingRights(viewer);
  const rows = rights.view ? await listEmsBriefings(getDb(), { statuses: ["approval", "scheduled"] }) : [];
  const items: TodoItem[] = [];
  for (const b of rows) {
    const phase = briefingPhase(b, now);
    const when = `${b.departments.replace(/,/g, ", ")}, ${formatMsk(b.startsAt)} МСК`;
    if (phase === "approval" && rights.supervisor && b.organizerId !== me)
      items.push({
        key: `br-${b.id}`,
        title: `Брифинг №${b.id}: согласовать`,
        note: when,
        link: `/ems/briefings/${b.id}`,
      });
    else if (phase === "running" && b.organizerId === me)
      items.push({
        key: `br-${b.id}`,
        title: `Брифинг №${b.id}: завершить`,
        note: when,
        link: `/ems/briefings/${b.id}`,
        late: isBriefingOverrun(b, now),
      });
  }
  return { id: "briefings", title: "Брифинги", href: "/ems/briefings", items };
}

/** Проверка на прогулы: отчёты на рассмотрении (по иерархии) и свои проверки без отчёта. */
async function truancyTodo(viewer: Viewer, now: Date): Promise<TodoGroup> {
  const me = viewer.discordId!;
  const items: TodoItem[] = [];
  if ((await truancyRights(viewer)).view) {
    const db = getDb();
    for (const c of await listTruancyForReview(db))
      if (await canDecideTruancy(viewer, c, "approve"))
        items.push({
          key: `tr-${c.id}`,
          title: `Проверка №${c.id}: маршрут №${c.routeNumber}`,
          note: `${c.authorName} · ${formatMsk(c.startsAt)} МСК`,
          link: `/ems/truancy/${c.id}`,
        });
    for (const c of await listMyTruancyChecks(db, me, now, 2)) {
      const phase = truancyPhase(c, now);
      if (phase === "active" || phase === "overdue" || phase === "rejected")
        items.push({
          key: `trm-${c.id}`,
          title: `Маршрут №${c.routeNumber}: ${phase === "rejected" ? "исправить отчёт" : "отправить отчёт"}`,
          note: `${formatMsk(c.startsAt)} МСК`,
          link: `/ems/truancy/${c.id}`,
          late: phase === "overdue",
        });
    }
  }
  return { id: "truancy", title: "Проверка на прогулы", href: "/ems/truancy", items };
}

/** Что ждёт решения этого человека — по тем же правам, что и на страницах разделов. */
export async function reviewTodo(
  viewer: Viewer,
  { visible = false, now = new Date() }: { visible?: boolean; now?: Date } = {},
): Promise<TodoGroup[]> {
  if (!viewer.actor || !viewer.discordId || !viewer.access.signedIn) return [];
  const [submissions, personnel, ...rest] = await Promise.all([
    submissionTodo(viewer, visible),
    personnelView(viewer),
    punishmentTodo(viewer),
    absenceTodo(viewer),
    workTodo(viewer),
    examTodo(viewer, now),
    eventTodo(viewer),
    briefingTodo(viewer, now),
    truancyTodo(viewer, now),
  ]);
  const executions: TodoGroup = {
    id: "executions",
    title: "Переводы ждут исполнения",
    href: "/ems/work/personnel?tab=todo",
    items: personnel.executions.map((x) => ({
      key: `tr-${x.submissionId ?? x.userId}`,
      title: x.userName,
      note: x.kind === "transfer" ? `${x.from || "—"} → ${x.to}` : "перевод из EMS",
      link: "/ems/work/personnel?tab=todo",
    })),
  };
  return filled([...submissions, executions, ...rest]);
}

/** То же для того, кто открыл страницу, — один раз на запрос (главная и меню). */
export const myReviewTodo = cache(async (): Promise<TodoGroup[]> => reviewTodo(await getViewer()));

/** Числа у пунктов меню: адрес раздела → сколько ждёт решения. Ошибка здесь не должна ронять страницу. */
export async function reviewCounts(): Promise<Record<string, number>> {
  try {
    const out: Record<string, number> = {};
    for (const g of await myReviewTodo()) {
      const path = g.href.split("?")[0]!;
      out[path] = (out[path] ?? 0) + g.items.length;
    }
    return out;
  } catch (e) {
    console.error("Счётчики меню", e);
    return {};
  }
}
