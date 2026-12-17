import "server-only";

import {
  ABSENCE_KIND_TITLE,
  type AbsenceKind,
  CALENDAR_SCOPE_TITLE,
  type CalendarKind,
  type CalendarPublicScope,
  type CalendarScope,
  type CalendarStatus,
  EMS_DEPARTMENTS,
  EMS_ENABLED,
  type EmsDepartment,
  emsCan,
  type EmsRightsRequest,
  isEmsDepartment,
  isLeadership,
  occurrencesOf,
  weeklyDepartments,
  isSeniorWeekly,
  weeklyTerms,
  weeklyWindowsIn,
} from "@shelby/core/site";
import { parseIso } from "@shelby/core";
import {
  type CalendarEventRow,
  calendarEventLink,
  listCalendarAbsences,
  listCalendarEvents,
  listCalendarExams,
  listCalendarWorkoffs,
  listCalendarWorkRequests,
  famqGameEventsBetween,
  listPsidOccurrences,
  listWeeklyDepartments,
  myCalendarRsvps,
} from "@shelby/db/site";
import { visibleAbsenceDepartments } from "./absences";
import { getDb } from "./db";
import { myPromotionDue } from "./ranks";
import { actorOf } from "./forms";
import { psidRights } from "./psid-checks";
import { employeeOptions, staffActors } from "./punishments";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Откуда запись — для фильтров «EMS», «Мой отдел», «Shelby» (игры семьи), «Личные». */
export type CalendarSource = "ems" | "dept" | "shelby" | "personal";

/** Запись календаря: разы событий людей и автоматические события из данных сайта. */
export interface CalendarItem {
  key: string;
  kind: CalendarKind;
  source: CalendarSource;
  title: string;
  start: Date;
  end: Date;
  /** Срок (момент), а не промежуток: показывается временем окончания. */
  deadline: boolean;
  /** Мой срок — для блока «Мои дедлайны». */
  mine: boolean;
  /** Подпись: видимость, отдел, участник. */
  tag: string;
  link: string | null;
  status: CalendarStatus | null;
  going: boolean;
}

const dep = (v: string | null | undefined): EmsDepartment | null => (v && isEmsDepartment(v) ? v : null);
const HOUR = 3_600_000;

const publicScope = (e: { scope: string }): CalendarPublicScope | null =>
  e.scope === "department" || e.scope === "ems" || e.scope === "open" ? e.scope : null;

export const scopeLabel = (e: { scope: string; department: string }) =>
  e.scope === "department"
    ? `Отдел ${e.department}`
    : (CALENDAR_SCOPE_TITLE[e.scope as CalendarScope] ?? e.scope);

async function rightsCheck(viewer: Viewer) {
  const a = viewer.actor;
  const grants = await getGrants();
  return (r: EmsRightsRequest) => !!a && emsCan(a, r, grants).allowed;
}

/** Можно ли видеть событие: своё, открытое или опубликованное там, где человек есть. */
async function canSee(viewer: Viewer, e: CalendarEventRow, can: (r: EmsRightsRequest) => boolean) {
  if (viewer.discordId && e.authorId === viewer.discordId) return true;
  // Чужое личное — только техадминистратору (№77).
  if (e.scope === "personal") return viewer.access.admin;
  if (e.status !== "published") return false;
  if (e.scope === "open") return true;
  const scope = publicScope(e);
  return (
    !!scope && can({ permission: "view", object: "events", eventScope: scope, department: dep(e.department) })
  );
}

/** Создавать события — только сотрудникам EMS: гостю, даже вошедшему, нельзя и личное (2026-12-08). */
export const canCreateEvents = (viewer: Viewer) => viewer.access.ems || viewer.access.admin;

/** Какие видимости человек может выбрать при создании и где без согласования. */
export async function calendarOptions(viewer: Viewer) {
  const can = await rightsCheck(viewer);
  const signedIn = viewer.access.signedIn && !!viewer.discordId;
  const options: { scope: CalendarScope; department: EmsDepartment | null; publish: boolean }[] = [];
  if (!signedIn) return { signedIn, options };
  if (!canCreateEvents(viewer)) return { signedIn, options };
  options.push({ scope: "personal", department: null, publish: true });
  // EMS выключен (`EMS_ENABLED`): событий отделов и всего EMS нет.
  for (const d of EMS_ENABLED ? EMS_DEPARTMENTS : []) {
    const r = { object: "events" as const, eventScope: "department" as const, department: d };
    const publish = can({ ...r, permission: "publish" });
    if (publish || can({ ...r, permission: "create" }))
      options.push({ scope: "department", department: d, publish });
  }
  const ems = { object: "events" as const, eventScope: "ems" as const, department: null };
  const emsPublish = can({ ...ems, permission: "publish" });
  if (EMS_ENABLED && (emsPublish || can({ ...ems, permission: "create" })))
    options.push({ scope: "ems", department: null, publish: emsPublish });
  if (can({ object: "events", eventScope: "open", department: null, permission: "publish" }))
    options.push({ scope: "open", department: null, publish: true });
  return { signedIn, options };
}

/** Отделы, HighStaff которых согласует предложение: отдела события или (для всего EMS) отделы автора. */
async function decisionDepartments(e: { scope: string; department: string; authorId: string }) {
  const d = dep(e.department);
  if (e.scope === "department") return d ? [d] : [];
  const author = await actorOf(e.authorId);
  return author ? EMS_DEPARTMENTS.filter((x) => author.departments.has(x)) : [];
}

/** Кто согласует предложенное событие (кроме автора). */
export async function calendarReviewers(e: { scope: string; department: string; authorId: string }) {
  const [staff, grants, departments] = await Promise.all([
    staffActors(),
    getGrants(),
    decisionDepartments(e),
  ]);
  const asks = departments.length ? departments : [null];
  return staff
    .filter(({ actor }) =>
      asks.some(
        (department) =>
          emsCan(actor, { permission: "approve", object: "events", department, authorId: e.authorId }, grants)
            .allowed,
      ),
    )
    .map(({ m }) => m.discordId)
    .filter((id) => id !== e.authorId);
}

/** Что можно с событием: видеть, править и отменять, согласовать, «Пойду», напоминания, участники. */
export async function calendarAccess(viewer: Viewer, e: CalendarEventRow) {
  const me = viewer.discordId;
  const a = viewer.actor;
  const can = await rightsCheck(viewer);
  const own = !!me && e.authorId === me;
  const view = await canSee(viewer, e, can);
  const scope = publicScope(e);
  const manage =
    e.status !== "cancelled" &&
    (scope
      ? can({ permission: "delete", object: "events", eventScope: scope, department: dep(e.department) })
      : viewer.access.admin);
  let decide = false;
  if (e.status === "pending" && me)
    for (const department of await decisionDepartments(e))
      decide ||= can({ permission: "approve", object: "events", department, authorId: e.authorId });
  if (e.status === "pending" && me && !decide)
    decide = can({ permission: "approve", object: "events", department: null, authorId: e.authorId });
  const going = me ? (await myCalendarRsvps(getDb(), me, [e.id])).has(e.id) : false;
  const rsvp = view && !!me && e.status === "published" && e.scope !== "personal";
  return {
    view: view || decide || manage,
    own,
    edit: e.status !== "cancelled" && canCreateEvents(viewer) && (own || manage),
    cancel: e.status !== "cancelled" && (own || manage),
    decide,
    rsvp,
    going,
    remind: e.status === "published" && (own || going),
    attendees: own || (!!a && (isLeadership(a) || a.admin)),
  };
}

/** Имя для подписи автора: из кэша сервера EMS, иначе ник профиля. */
export async function viewerName(viewer: Viewer): Promise<string> {
  const me = viewer.discordId ?? "";
  const people = viewer.actor?.employee ? await employeeOptions() : [];
  return people.find((p) => p.discordId === me)?.name ?? viewer.profile?.nick ?? me;
}

/**
 * Всё, что человек видит в календаре за период [from, to): разы событий и автоматические события.
 * Гость — только открытые события.
 */
export async function calendarItems(viewer: Viewer, from: Date, to: Date): Promise<CalendarItem[]> {
  const me = viewer.discordId;
  const a = viewer.actor;
  const db = getDb();
  const can = await rightsCheck(viewer);
  const items: CalendarItem[] = [];

  const events = await listCalendarEvents(
    db,
    from,
    to,
    viewer.access.signedIn ? me : null,
    viewer.access.admin,
  );
  const visible: CalendarEventRow[] = [];
  for (const e of events)
    // EMS выключен (`EMS_ENABLED`): только общие и личные события.
    if ((EMS_ENABLED || e.scope === "open" || e.scope === "personal") && (await canSee(viewer, e, can)))
      visible.push(e);
  const going = me
    ? await myCalendarRsvps(
        db,
        me,
        visible.map((e) => e.id),
      )
    : new Set<number>();
  for (const e of visible)
    for (const o of occurrencesOf(e, from, to))
      items.push({
        key: `e:${e.id}:${o.start.getTime()}`,
        kind: "event",
        source: e.scope === "personal" ? "personal" : e.scope === "department" ? "dept" : "ems",
        title: e.title,
        start: o.start,
        end: o.end,
        deadline: false,
        mine: e.authorId === me,
        tag:
          e.scope === "personal" && e.authorId !== me ? `${scopeLabel(e)} · ${e.authorName}` : scopeLabel(e),
        link: calendarEventLink(e.id),
        status: e.status as CalendarStatus,
        going: going.has(e.id),
      });

  // Игры семьи (Е5): анонсы бота семьи — участникам семьи; «мои» — куда записан.
  if (viewer.access.family || viewer.access.familyLead)
    for (const g of await famqGameEventsBetween(db, from, to)) {
      const start = parseIso(g.startsAt);
      if (!start) continue;
      const joined = !!me && g.participants.includes(me);
      items.push({
        key: `g:${g.id}`,
        kind: "game",
        source: "shelby",
        title: g.gameName,
        start,
        end: new Date(start.getTime() + HOUR),
        deadline: false,
        mine: joined,
        tag: `Shelby · ${g.participants.length} зап.`,
        link: `/famq/events#game-${g.id}`,
        status: null,
        going: joined,
      });
    }

  if (!EMS_ENABLED || !me || !a?.employee) return sortItems(items);

  const [weeklyDepts, psid, absenceDepts, workoffs, exams, requests] = await Promise.all([
    listWeeklyDepartments(db),
    psidRights(viewer),
    visibleAbsenceDepartments(viewer),
    listCalendarWorkoffs(db, from, to, me),
    listCalendarExams(db, from, to, me),
    listCalendarWorkRequests(db, from, to, me),
  ]);

  // Недельники — тех отделов человека, где они есть ("" — High Staff).
  const ownWeekly = weeklyDepartments(a);
  const mineWeekly = weeklyDepts.filter((d) => ownWeekly.includes(d));
  for (const w of weeklyWindowsIn(from, to))
    for (const d of mineWeekly)
      items.push({
        key: `w:${d}:${w.start.getTime()}`,
        kind: "weekly",
        source: "dept",
        title: `Недельник ${d || "High Staff"}`,
        start: w.start,
        // Старший состав — до воскресенья 08:00 (№127).
        end: isSeniorWeekly(d) ? weeklyTerms(d, w.start).due : w.end,
        deadline: false,
        mine: true,
        tag: isSeniorWeekly(d) ? "ЧТ–ВС 08:00, МСК" : "ЧТ–СБ, МСК",
        link: "/ems/me/rank",
        status: null,
        going: false,
      });

  if (psid.view)
    for (const o of await listPsidOccurrences(db, from, to))
      items.push({
        key: `p:${o.slot.id}:${o.at.getTime()}`,
        kind: "psid",
        source: "dept",
        title: `Проверка PSID: ${o.slot.faction}`,
        start: o.at,
        end: new Date(o.at.getTime() + HOUR),
        deadline: false,
        mine: o.slot.responsibleId === me,
        tag: o.slot.responsibleName,
        link: "/ems/psid/checks",
        status: null,
        going: false,
      });

  for (const x of await listCalendarAbsences(db, from, to, { subjectId: me, departments: absenceDepts })) {
    const own = x.subjectId === me;
    const kind = ABSENCE_KIND_TITLE[x.kind as AbsenceKind] ?? x.kind;
    items.push({
      key: `a:${x.id}`,
      kind: "absence",
      source: own ? "personal" : "dept",
      title: own
        ? `${kind}${x.status === "pending" ? " (на рассмотрении)" : ""}`
        : `${kind}: ${x.subjectName}`,
      start: x.startsAt,
      end: x.endsAt,
      deadline: false,
      mine: own,
      tag: x.department || "—",
      // Техадминистратор правит и отменяет на карточке, своё тоже (№88).
      link: own && !viewer.access.admin ? "/ems/me/absences" : `/ems/work/absences/${x.id}`,
      status: null,
      going: false,
    });
  }

  for (const p of workoffs) {
    const own = p.subjectId === me;
    items.push({
      key: `d:${p.id}`,
      kind: "punishment",
      source: own ? "personal" : "dept",
      title: own ? "Срок отработки взыскания" : `Отработка: ${p.subjectName}`,
      start: p.dueAt!,
      end: p.dueAt!,
      deadline: true,
      mine: own,
      tag: p.department || "—",
      link: own ? "/ems/me/discipline" : "/ems/work/discipline",
      status: null,
      going: false,
    });
  }

  for (const x of exams) {
    const own = x.subjectId === me;
    items.push({
      key: `x:${x.id}`,
      kind: "exam",
      source: own ? "personal" : "dept",
      title: own ? x.examTitle : `${x.examTitle}: ${x.subjectName}`,
      start: x.scheduledAt!,
      end: new Date(x.scheduledAt!.getTime() + HOUR),
      deadline: false,
      mine: own,
      tag: x.channelName ? `# ${x.channelName}` : x.department,
      link: `/ems/exams/${x.id}`,
      status: null,
      going: false,
    });
  }

  for (const r of requests) {
    const own = r.subjectId === me;
    items.push({
      key: `r:${r.id}`,
      kind: "work",
      source: own ? "personal" : "dept",
      title: own ? "Ответ на запрос о работе" : `Запрос о работе: ${r.subjectName}`,
      start: r.dueAt,
      end: r.dueAt,
      deadline: true,
      mine: own,
      tag: own ? `от ${r.initiatorName}` : r.department || "—",
      link: own ? "/ems/me/work" : "/ems/work/control",
      status: null,
      going: false,
    });
  }

  const due = await myPromotionDue(viewer);
  if (due && due >= from && due < to)
    items.push({
      key: `u:${due.getTime()}`,
      kind: "promotion",
      source: "personal",
      title: "Крайний срок повышения",
      start: due,
      end: due,
      deadline: true,
      mine: true,
      tag: "по общим срокам",
      link: "/ems/me/rank",
      status: null,
      going: false,
    });

  return sortItems(items);
}

const sortItems = (items: CalendarItem[]) =>
  items.sort((x, y) => x.start.getTime() - y.start.getTime() || x.title.localeCompare(y.title, "ru"));

/** Сроки человека: конец окна своего недельника, своя отработка, ответ на запрос о работе. */
export const deadlinesOf = (items: readonly CalendarItem[], now: Date) =>
  items
    .filter((i) => i.mine && (i.deadline || i.kind === "weekly") && i.end.getTime() > now.getTime())
    // Окно недельника кончается в полночь: срок показываем последней минутой субботы, как на «Моём ранге».
    .map((i) => ({ ...i, due: i.kind === "weekly" ? new Date(i.end.getTime() - 60_000) : i.end }))
    .sort((x, y) => x.due.getTime() - y.due.getTime());

/** Ближайшие события на неделю вперёд: без сроков и недельников, только опубликованные. */
export const upcomingOf = (items: readonly CalendarItem[], now: Date, limit = 8) =>
  items
    .filter(
      (i) =>
        !i.deadline &&
        i.kind !== "weekly" &&
        // Чужие личные техадминистратор видит только в самом календаре.
        (i.kind !== "event" || i.source !== "personal" || i.mine) &&
        (i.status === null || i.status === "published") &&
        i.start.getTime() < now.getTime() + 7 * 24 * HOUR &&
        i.end.getTime() > now.getTime(),
    )
    .slice(0, limit);
