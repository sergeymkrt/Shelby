import "server-only";

import {
  type ActionWeek,
  type EmsDepartment,
  EMS_DEPARTMENTS,
  emsCan,
  evidenceItems,
  evidencePoints,
  tallyEvidence,
  hasWeekly,
  honorEditable,
  isLeadership,
  parsePremiumPlaces,
  type PremiumPerson,
  type PremiumPick,
  type PremiumTie,
  type PremiumPlaces,
  applyPremiumOverrides,
  autoPremiums,
  premiumLine,
  rankRating,
  serviceWeeks,
  shiftActionWeek,
  weeklyReportWeek,
} from "@shelby/core/site";
import {
  getEmsSubmissionRatingCounts,
  getEmsSubmissionRatings,
  getPremiumWeek,
  listApprovedWeeklies,
  listPremiumOverrides,
  serviceSinceOf,
} from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { answersOf, submissionSchema } from "./forms";
import { employeeOptions, staffActors } from "./punishments";
import { listMemberDetails } from "./public-ems";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

export interface RatingEntry {
  userId: string;
  name: string;
  staticId: string | null;
  rank: number | null;
  /** Баллы принятого недельника; null — недельника нет. */
  points: number | null;
  actions: number;
  place: number | null;
  /** Принятый недельник — ссылка на карточку отчёта. */
  reportId: number | null;
}

/** Что можно зрителю: видеть рейтинг отделов, премии, выбирать на доску почёта. */
export async function ratingRights(viewer: Viewer) {
  const a = viewer.actor;
  if (!a) return { view: [] as EmsDepartment[], premiums: false, honor: [] as EmsDepartment[] };
  const grants = await getGrants();
  const can = (permission: "view" | "publish" | "configure", department?: EmsDepartment) =>
    emsCan(a, { object: "ratings", permission, department }, grants).allowed;
  return {
    view: EMS_DEPARTMENTS.filter((d) => can("view", d)),
    premiums: can("configure"),
    honor: EMS_DEPARTMENTS.filter((d) => can("publish", d)),
  };
}

/**
 * Принятые недельники недели: по отделу формы — баллы (засчитанные доказательства × вес вопроса) и
 * действия (число засчитанных доказательств). Два принятых недельника одного отдела — берётся последний.
 */
const weekScores = cache(async (weekKey: string, start: number) => {
  const db = getDb();
  const rows = await listApprovedWeeklies(db, { start: new Date(start) });
  const out = new Map<EmsDepartment, Map<string, { points: number; actions: number; reportId: number }>>();
  for (const { submission: s, department } of rows) {
    if (!s.authorId || !EMS_DEPARTMENTS.includes(department as EmsDepartment)) continue;
    if (weeklyReportWeek(s.createdAt).key !== weekKey) continue;
    const { schema } = await submissionSchema(s);
    const items = evidenceItems(schema, answersOf(s.answers));
    const [ratings, counts] = await Promise.all([
      getEmsSubmissionRatings(db, s.id),
      getEmsSubmissionRatingCounts(db, s.id),
    ]);
    const points = evidencePoints(schema, items, ratings, counts);
    // Ссылка на папку или архив — столько действий, сколько засчитал проверяющий.
    const actions = tallyEvidence(items, ratings, counts).actions;
    const d = department as EmsDepartment;
    if (!out.has(d)) out.set(d, new Map());
    out.get(d)!.set(s.authorId, { points: points.confirmed, actions, reportId: s.id });
  }
  return out;
});

/** Рейтинг отделов недели: сотрудники отдела, места по баллам; без недельника — внизу без места. */
export const weekRatings = (week: ActionWeek) => ratingsOf(week.key, week.start.getTime());

const ratingsOf = cache(async (key: string, start: number): Promise<Map<EmsDepartment, RatingEntry[]>> => {
  const [people, scores] = await Promise.all([employeeOptions(), weekScores(key, start)]);
  const out = new Map<EmsDepartment, RatingEntry[]>();
  for (const d of EMS_DEPARTMENTS) {
    const dept = scores.get(d) ?? new Map();
    const rows = people
      .filter((p) => p.departments.includes(d))
      .map((p) => {
        const sc = dept.get(p.discordId);
        return {
          userId: p.discordId,
          name: p.name,
          staticId: p.staticId,
          rank: p.rank,
          points: sc ? sc.points : null,
          actions: sc?.actions ?? 0,
          reportId: sc?.reportId ?? null,
        };
      });
    out.set(d, rankRating(rows));
  }
  return out;
});

export interface PremiumRow extends PremiumPick {
  name: string;
  staticId: string | null;
  rank: number | null;
  weeks: number | null;
  /** Недели заданы руководством, а не от входа на сервер. */
  weeksManual: boolean;
  line: string;
}

/** Премии недели: автосписок, ничьи, ручные исключения, строки экспорта. */
export async function premiumsOf(week: ActionWeek) {
  const db = getDb();
  const [staff, people, ratings, prev, row, overrides] = await Promise.all([
    staffActors(),
    employeeOptions(),
    weekRatings(week),
    weekRatings(shiftActionWeek(week, -1)),
    getPremiumWeek(db, week.key),
    listPremiumOverrides(db, week.key),
  ]);
  const places: PremiumPlaces = parsePremiumPlaces(row?.places);
  const approvedThisWeek = new Set<string>();
  for (const list of ratings.values())
    for (const r of list) if (r.points !== null) approvedThisWeek.add(r.userId);
  const prevFirst = new Set<string>();
  for (const list of prev.values()) for (const r of list) if (r.place === 1) prevFirst.add(r.userId);
  const persons: PremiumPerson[] = staff.map(({ m, actor }) => ({
    userId: m.discordId,
    leadership: isLeadership(actor),
    highStaff: actor.highStaff,
    departments: EMS_DEPARTMENTS.filter((d) => actor.departments.has(d)),
    weeklyApproved: approvedThisWeek.has(m.discordId),
    prevFirst: prevFirst.has(m.discordId),
  }));
  const { picks, ties } = autoPremiums(persons, ratings, places);
  const final = applyPremiumOverrides(
    picks,
    overrides.map((o) => ({ userId: o.userId, action: o.action as "add" | "remove", reason: o.reason })),
  );
  const byId = new Map(people.map((p) => [p.discordId, p]));
  const ids = [...new Set([...final.map((p) => p.userId), ...overrides.map((o) => o.userId)])];
  const [since, details] = await Promise.all([serviceSinceOf(db, ids), listMemberDetails(ids)]);
  const rows: PremiumRow[] = final.map((p) => {
    const person = byId.get(p.userId);
    const name = person?.name ?? details.get(p.userId)?.name ?? p.userId;
    const staticId = person?.staticId ?? details.get(p.userId)?.staticId ?? null;
    const rank = person?.rank ?? null;
    const s = since.get(p.userId);
    const weeks = serviceWeeks(s?.since ?? null, week.end);
    return {
      ...p,
      name,
      staticId,
      rank,
      weeks,
      weeksManual: !!s?.manual,
      line: premiumLine({ name, staticId, rank, weeks }),
    };
  });
  const nameOf = (id: string) => byId.get(id)?.name ?? details.get(id)?.name ?? id;
  return {
    places,
    status: (row?.status === "approved" ? "approved" : "draft") as "approved" | "draft",
    approvedLines: row?.lines ?? null,
    approvedBy: row?.approvedBy ?? null,
    approvedAt: row?.approvedAt ?? null,
    rows,
    // Ничья решена, если руководство добавило или убрало кого-то из её участников.
    ties: ties
      .filter((t: PremiumTie) => !t.userIds.some((id) => overrides.some((o) => o.userId === id)))
      .map((t) => ({ ...t, names: t.userIds.map(nameOf) })),
    overrides: overrides.map((o) => ({ ...o, name: nameOf(o.userId) })),
    staff: people.map((p) => ({ discordId: p.discordId, name: p.name, staticId: p.staticId })),
  };
}

export const honorRows = (d: EmsDepartment, rows: RatingEntry[]) =>
  hasWeekly(d) ? rows.filter((r) => r.place !== null) : rows;

/** Кандидаты на доску почёта: сотрудники отдела с местом в рейтинге недели; в IN рейтинга нет — все. */
export async function honorCandidates(week: ActionWeek): Promise<Map<EmsDepartment, RatingEntry[]>> {
  const ratings = await weekRatings(week);
  return new Map([...ratings].map(([d, rows]) => [d, honorRows(d, rows)]));
}

/** Выбор на доску почёта за неделю открыт: неделя закончилась, следующая ещё идёт. */
export const honorOpen = (week: ActionWeek, now = new Date()) =>
  now.getTime() >= week.end.getTime() && honorEditable(week.end, now);
