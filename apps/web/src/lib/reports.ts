import "server-only";

import {
  EMS_DEPARTMENTS,
  type EmsActor,
  emsCan,
  isChief,
  isTakeStale,
  type SubmissionStatus,
} from "@shelby/core/site";
import { type EmsFormRow, getEmsMemberNames, listEmsReports, type ReportFilters } from "@shelby/db/site";
import { getDb } from "./db";
import { actorOf, formRequest } from "./forms";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Видит ли человек реестр отчётов (Д3): у него есть просмотр отчётов хотя бы одного отдела. */
export async function canSeeReports(viewer: Viewer): Promise<boolean> {
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn) return false;
  if (a.admin) return true;
  const grants = await getGrants();
  return [null, ...EMS_DEPARTMENTS].some(
    (department) =>
      emsCan(a, { permission: "view", object: "reports", department }, grants).allowed ||
      emsCan(a, { permission: "review", object: "reports", department, reportKind: "promotion" }, grants)
        .allowed,
  );
}

export interface ReportRow {
  id: number;
  token: string;
  title: string;
  department: string;
  kind: "promotion" | "weekly" | null;
  status: SubmissionStatus;
  authorName: string;
  staticId: string | null;
  rankFrom: number | null;
  rankTo: number | null;
  late: boolean;
  createdAt: Date;
  reviewer: string | null;
  mine: boolean;
  /** Может взять сейчас: ждёт и есть право, или чужая бронь старше 30 минут. */
  canTake: boolean;
}

export const REPORT_TABS = {
  pending: { title: "Ожидают", statuses: ["pending"] },
  taken: { title: "На рассмотрении", statuses: ["taken", "revision"] },
  all: { title: "Все", statuses: [] },
  history: { title: "История", statuses: ["approved", "rejected", "withdrawn"] },
} as const satisfies Record<string, { title: string; statuses: readonly SubmissionStatus[] }>;
export type ReportTab = keyof typeof REPORT_TABS;

/**
 * Отчёты, которые человек видит (§7.2), с фильтрами Д3. Анонимных отчётов не бывает: отчёт подаёт автор
 * своего отдела. Права — по каждой строке: просмотр отдела или право рассматривать этот отчёт.
 */
export async function reportRegistry(viewer: Viewer, filters: ReportFilters): Promise<ReportRow[]> {
  const a = viewer.actor;
  if (!a) return [];
  const db = getDb();
  const [rows, grants] = await Promise.all([listEmsReports(db, filters), getGrants()]);
  const authors = new Map<string, EmsActor | null>();
  const authorOf = async (id: string) => {
    if (!authors.has(id)) authors.set(id, await actorOf(id));
    return authors.get(id)!;
  };
  const visible: { row: (typeof rows)[number]; canTake: boolean }[] = [];
  for (const row of rows) {
    const { submission: s, form } = row;
    // Своё в реестре — только у тех, кто решает и по своему: CD и DCD (№115, №116).
    if (s.authorId === viewer.discordId && !a.admin && !isChief(a)) continue;
    const req = (p: "view" | "review", f: EmsFormRow, author: EmsActor | null) =>
      emsCan(a, formRequest(f, p, { authorId: s.authorId, author, createdAt: s.createdAt }), grants).allowed;
    const author = await authorOf(s.authorId);
    const review = req("review", form, author);
    if (!review && !req("view", form, author)) continue;
    const status = s.status as SubmissionStatus;
    const canTake =
      review &&
      (status === "pending" ||
        (status === "taken" && s.reviewerId !== viewer.discordId && isTakeStale(s.takenAt)));
    visible.push({ row, canTake });
  }
  const names = await getEmsMemberNames(
    db,
    visible.map((v) => v.row.submission.reviewerId).filter((x): x is string => !!x),
  );
  return visible.map(({ row: { submission: s, form }, canTake }) => ({
    id: s.id,
    token: s.token,
    title: form.title,
    department: form.department,
    kind: (form.reportKind as "promotion" | "weekly" | null) ?? null,
    status: s.status as SubmissionStatus,
    authorName: s.authorName ?? "—",
    staticId: s.staticId,
    rankFrom: s.rankFrom,
    rankTo: s.rankTo,
    late: s.late,
    createdAt: s.createdAt,
    reviewer: s.reviewerId ? (names.get(s.reviewerId) ?? s.reviewerId) : null,
    mine: s.reviewerId !== null && s.reviewerId === viewer.discordId,
    canTake,
  }));
}

/**
 * Следующий отчёт для проверяющего — чтобы после решения не возвращаться в очередь: сначала свои брони,
 * потом ждущие с самого старого, потом зависшие чужие брони. Текущий отчёт пропускаем.
 */
export async function nextReportId(viewer: Viewer, currentId: number): Promise<number | null> {
  const rows = (await reportRegistry(viewer, { statuses: ["pending", "taken"] })).filter(
    (r) => r.id !== currentId,
  );
  const oldest = (xs: ReportRow[]) => xs.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const next =
    oldest(rows.filter((r) => r.status === "taken" && r.mine))[0] ??
    oldest(rows.filter((r) => r.status === "pending" && r.canTake))[0] ??
    oldest(rows.filter((r) => r.status === "taken" && r.canTake))[0];
  return next?.id ?? null;
}
