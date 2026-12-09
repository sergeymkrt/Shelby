import type { EvidenceVerdict, SubmissionStatus } from "@shelby/core/site";
import { and, asc, desc, eq, gte, inArray, like, lt, or } from "drizzle-orm";
import type { Db } from "../client";
import { emsForms, emsSubmissionRatingEvents, emsSubmissionRatings, emsSubmissions } from "../schema";

export interface ReportFilters {
  statuses?: readonly SubmissionStatus[];
  /** Отделы форм; "" — общие (High Staff). Не задано — все. */
  departments?: readonly string[];
  kinds?: readonly ("promotion" | "weekly")[];
  /** Имя или Static автора: часть строки. */
  author?: string;
  reviewerId?: string;
  /** Подан не раньше / раньше. */
  from?: Date;
  to?: Date;
  rankTo?: number;
  limit?: number;
}

/**
 * Отчёты (формы с объектом прав `reports`) для реестра Д3: свежие сверху. Кто что видит, решает сайт по
 * каждой строке функцией прав — здесь только фильтры.
 */
export async function listEmsReports(db: Db, f: ReportFilters = {}) {
  const author = f.author?.trim().slice(0, 64);
  return db
    .select({ submission: emsSubmissions, form: emsForms })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(
      and(
        eq(emsForms.rightsObject, "reports"),
        f.statuses?.length ? inArray(emsSubmissions.status, [...f.statuses]) : undefined,
        f.departments
          ? inArray(emsForms.department, f.departments.length ? [...f.departments] : ["-"])
          : undefined,
        f.kinds?.length ? inArray(emsForms.reportKind, [...f.kinds]) : undefined,
        author
          ? or(like(emsSubmissions.authorName, `%${author}%`), like(emsSubmissions.staticId, `%${author}%`))
          : undefined,
        f.reviewerId ? eq(emsSubmissions.reviewerId, f.reviewerId) : undefined,
        f.from ? gte(emsSubmissions.createdAt, f.from) : undefined,
        f.to ? lt(emsSubmissions.createdAt, f.to) : undefined,
        f.rankTo ? eq(emsSubmissions.rankTo, f.rankTo) : undefined,
      ),
    )
    .orderBy(desc(emsSubmissions.id))
    .limit(Math.min(f.limit ?? 300, 1000));
}

export async function getEmsSubmissionRatings(
  db: Db,
  submissionId: number,
): Promise<Map<string, EvidenceVerdict>> {
  const rows = await db
    .select({ item: emsSubmissionRatings.item, verdict: emsSubmissionRatings.verdict })
    .from(emsSubmissionRatings)
    .where(eq(emsSubmissionRatings.submissionId, submissionId));
  return new Map(rows.map((r) => [r.item, r.verdict as EvidenceVerdict]));
}

/** Число действий у засчитанных ссылок и архивов: пункт → число. */
export async function getEmsSubmissionRatingCounts(
  db: Db,
  submissionId: number,
): Promise<Map<string, number>> {
  const rows = await db
    .select({ item: emsSubmissionRatings.item, count: emsSubmissionRatings.count })
    .from(emsSubmissionRatings)
    .where(eq(emsSubmissionRatings.submissionId, submissionId));
  return new Map(rows.flatMap((r) => (r.count === null ? [] : [[r.item, r.count] as const])));
}

export async function listEmsRatingEvents(db: Db, submissionId: number) {
  return db
    .select()
    .from(emsSubmissionRatingEvents)
    .where(eq(emsSubmissionRatingEvents.submissionId, submissionId))
    .orderBy(asc(emsSubmissionRatingEvents.id));
}

export type RateResult =
  { ok: true; previous: EvidenceVerdict | null } | { ok: false; reason: "not_reviewer" | "same" };

/**
 * Оценить доказательство. Только своему проверяющему и только пока заявка на рассмотрении. Та же оценка
 * второй раз ничего не пишет; смена оценки или числа действий у ссылки и архива — новая строка истории.
 */
export async function rateEmsSubmissionItem(
  db: Db,
  r: {
    submissionId: number;
    item: string;
    verdict: EvidenceVerdict;
    /** Ссылка или архив: сколько действий засчитано; у отдельного файла и у «не засчитано» — null. */
    count?: number | null;
    reason: string | null;
    actorId: string;
  },
  now = new Date(),
): Promise<RateResult> {
  return db.transaction(async (tx) => {
    const [s] = await tx
      .select({ status: emsSubmissions.status, reviewerId: emsSubmissions.reviewerId })
      .from(emsSubmissions)
      .where(eq(emsSubmissions.id, r.submissionId))
      .for("update");
    if (!s || s.status !== "taken" || s.reviewerId !== r.actorId)
      return { ok: false, reason: "not_reviewer" } as const;
    const count = r.verdict === "up" ? (r.count ?? null) : null;
    const [old] = await tx
      .select({ verdict: emsSubmissionRatings.verdict, count: emsSubmissionRatings.count })
      .from(emsSubmissionRatings)
      .where(
        and(eq(emsSubmissionRatings.submissionId, r.submissionId), eq(emsSubmissionRatings.item, r.item)),
      );
    const previous = (old?.verdict as EvidenceVerdict | undefined) ?? null;
    if (previous === r.verdict && (old?.count ?? null) === count)
      return { ok: false, reason: "same" } as const;
    await tx
      .insert(emsSubmissionRatings)
      .values({
        submissionId: r.submissionId,
        item: r.item,
        verdict: r.verdict,
        count,
        reviewerId: r.actorId,
        at: now,
      })
      .onDuplicateKeyUpdate({ set: { verdict: r.verdict, count, reviewerId: r.actorId, at: now } });
    await tx.insert(emsSubmissionRatingEvents).values({
      submissionId: r.submissionId,
      item: r.item,
      verdict: r.verdict,
      previous,
      count,
      reason: r.reason,
      actorId: r.actorId,
      at: now,
    });
    return { ok: true, previous } as const;
  });
}
