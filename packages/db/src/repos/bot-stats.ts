/**
 * Статистика веб-панели бота семьи (ТЗ, раздел 16): главная, контракты, выговоры, баллы. Только чтение
 * таблиц бота. Время в таблицах бота — ISO МСК (`nowIso`), поэтому границы периода сравниваются строками
 * в том же формате.
 */
import {
  and,
  asc,
  type Column,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import {
  applications,
  changeRequests,
  contractPayouts as payouts,
  contractReports as reports,
  familyMembers,
  pointsHistory,
  promotionRequests,
  users,
  warnings,
} from "../schema";

/** Период: [since, until) как Date; null — без границы. */
export interface StatsPeriod {
  since: Date | null;
  until: Date | null;
}
const iso = (d: Date | null) => (d ? nowIso(d) : null);
const n = (v: unknown) => Number(v ?? 0);

function between(col: Column, p: StatsPeriod): SQL[] {
  const out: SQL[] = [];
  const s = iso(p.since);
  const u = iso(p.until);
  if (s) out.push(gte(col, s));
  if (u) out.push(lt(col, u));
  return out;
}

// ---------------- Главная ----------------

export async function homeStats(db: Db, p: StatsPeriod) {
  const [
    [apps],
    [appsNew],
    [changes],
    [promos],
    [pending],
    [reviewed],
    [activeWarnings],
    [issued],
    [points],
  ] = await Promise.all([
    db
      .select({
        pending: sql<number>`sum(${applications.status} = 'pending')`,
        claimed: sql<number>`sum(${applications.status} = 'claimed')`,
      })
      .from(applications),
    db
      .select({ n: count() })
      .from(applications)
      .where(and(sql`${applications.status} <> 'draft'`, ...between(applications.createdAt, p))),
    db.select({ n: count() }).from(changeRequests).where(eq(changeRequests.status, "PENDING")),
    db.select({ n: count() }).from(promotionRequests).where(eq(promotionRequests.status, "PENDING")),
    db.select({ n: count() }).from(reports).where(eq(reports.status, "PENDING")),
    db
      .select({
        approved: sql<number>`sum(${reports.status} = 'APPROVED')`,
        rejected: sql<number>`sum(${reports.status} = 'REJECTED')`,
      })
      .from(reports)
      .where(and(isNotNull(reports.reviewedAt), ...between(reports.reviewedAt, p))),
    db.select({ n: count() }).from(warnings).where(eq(warnings.active, 1)),
    db
      .select({ n: count() })
      .from(warnings)
      .where(and(...between(warnings.createdAt, p))),
    db
      .select({ avg: sql<number>`avg(${users.points})`, n: count() })
      .from(users)
      .where(and(isNull(users.leftAt), isNotNull(users.points))),
  ]);
  return {
    applications: { pending: n(apps?.pending), claimed: n(apps?.claimed), submitted: n(appsNew?.n) },
    changeRequests: n(changes?.n),
    promotionRequests: n(promos?.n),
    contracts: { pending: n(pending?.n), approved: n(reviewed?.approved), rejected: n(reviewed?.rejected) },
    warnings: { active: n(activeWarnings?.n), issued: n(issued?.n) },
    points: { average: points?.n ? Number(points.avg) : null, people: n(points?.n) },
  };
}

/** Сколько участников с делом ниже порога. */
export async function countBelow(db: Db, threshold: number) {
  const [row] = await db
    .select({ n: count() })
    .from(users)
    .where(and(isNull(users.leftAt), sql`${users.points} < ${threshold}`));
  return n(row?.n);
}

// ---------------- Контракты ----------------

export interface ContractStatsFilter extends StatsPeriod {
  memberId?: string | null;
  categoryId?: number | null;
}

function reportFilter(
  f: ContractStatsFilter,
  dateCol: typeof reports.createdAt | typeof reports.reviewedAt = reports.createdAt,
): SQL[] {
  const where = between(dateCol, f);
  if (f.memberId) where.push(eq(reports.memberId, f.memberId));
  if (f.categoryId) where.push(eq(reports.categoryId, f.categoryId));
  return where;
}

/**
 * Обзор контрактов. Подано — по дате подачи; одобрено и отклонено — по дате рассмотрения; выплачено — по дате
 * проведённой выплаты (сумма одобренных отчётов этой выплаты, каждый отчёт входит в одну выплату).
 */
export async function contractStats(db: Db, f: ContractStatsFilter) {
  const [[submitted], [reviewed], [paid], byOption, top] = await Promise.all([
    db
      .select({ n: count(), pending: sql<number>`sum(${reports.status} = 'PENDING')` })
      .from(reports)
      .where(and(...reportFilter(f))),
    db
      .select({
        approved: sql<number>`sum(${reports.status} = 'APPROVED')`,
        rejected: sql<number>`sum(${reports.status} = 'REJECTED')`,
        approvedSum: sql<number>`coalesce(sum(case when ${reports.status} = 'APPROVED' then ${reports.totalAmount} end), 0)`,
      })
      .from(reports)
      .where(and(isNotNull(reports.reviewedAt), ...reportFilter(f, reports.reviewedAt))),
    db
      .select({
        sum: sql<number>`coalesce(sum(${reports.totalAmount}), 0)`,
        n: count(),
        payouts: sql<number>`count(distinct ${payouts.id})`,
      })
      .from(reports)
      .innerJoin(payouts, eq(reports.payoutId, payouts.id))
      .where(
        and(
          eq(reports.status, "APPROVED"),
          ...between(payouts.createdAt, f),
          ...(f.memberId ? [eq(reports.memberId, f.memberId)] : []),
          ...(f.categoryId ? [eq(reports.categoryId, f.categoryId)] : []),
        ),
      ),
    db
      .select({
        category: reports.categoryName,
        option: reports.optionName,
        n: count(),
        sum: sql<number>`coalesce(sum(${reports.totalAmount}), 0)`,
      })
      .from(reports)
      .where(
        and(
          eq(reports.status, "APPROVED"),
          isNotNull(reports.reviewedAt),
          ...reportFilter(f, reports.reviewedAt),
        ),
      )
      .groupBy(reports.categoryName, reports.optionName)
      .orderBy(desc(sql`sum(${reports.totalAmount})`)),
    db
      .select({
        memberId: reports.memberId,
        n: count(),
        sum: sql<number>`coalesce(sum(${reports.totalAmount}), 0)`,
      })
      .from(reports)
      .where(
        and(
          eq(reports.status, "APPROVED"),
          isNotNull(reports.reviewedAt),
          ...reportFilter(f, reports.reviewedAt),
        ),
      )
      .groupBy(reports.memberId)
      .orderBy(desc(sql`sum(${reports.totalAmount})`))
      .limit(15),
  ]);
  return {
    submitted: n(submitted?.n),
    pending: n(submitted?.pending),
    approved: n(reviewed?.approved),
    rejected: n(reviewed?.rejected),
    approvedSum: n(reviewed?.approvedSum),
    paidSum: n(paid?.sum),
    paidReports: n(paid?.n),
    payouts: n(paid?.payouts),
    byOption: byOption.map((r) => ({ category: r.category, option: r.option, n: n(r.n), sum: n(r.sum) })),
    top: top.map((r) => ({ memberId: r.memberId, n: n(r.n), sum: n(r.sum) })),
  };
}

// ---------------- Выговоры ----------------

export interface WarningStatsFilter extends StatsPeriod {
  memberId?: string | null;
  authorId?: string | null;
}

/**
 * Выговоры. Выдано — по дате выдачи; снято вручную — по дате снятия (removed_by есть); истекло — снятые
 * без снявшего (их снимает планировщик по сроку); активны — сейчас (active = 1).
 */
export async function warningStats(db: Db, f: WarningStatsFilter) {
  const who: SQL[] = [];
  if (f.memberId) who.push(eq(warnings.userId, f.memberId));
  if (f.authorId) who.push(eq(warnings.authorId, f.authorId));
  const [[issued], [removed], [active], byAuthor, byReason, byDay] = await Promise.all([
    db
      .select({ n: count() })
      .from(warnings)
      .where(and(...who, ...between(warnings.createdAt, f))),
    db
      .select({
        manual: sql<number>`sum(${warnings.removedBy} is not null)`,
        expired: sql<number>`sum(${warnings.removedBy} is null)`,
      })
      .from(warnings)
      .where(and(...who, isNotNull(warnings.removedAt), ...between(warnings.removedAt, f))),
    db
      .select({ n: count() })
      .from(warnings)
      .where(and(...who, eq(warnings.active, 1))),
    db
      .select({ authorId: warnings.authorId, n: count() })
      .from(warnings)
      .where(and(...who, ...between(warnings.createdAt, f)))
      .groupBy(warnings.authorId)
      .orderBy(desc(count()))
      .limit(10),
    db
      .select({ reason: warnings.reason, n: count() })
      .from(warnings)
      .where(and(...who, ...between(warnings.createdAt, f)))
      .groupBy(warnings.reason)
      .orderBy(desc(count()))
      .limit(10),
    db
      .select({ day: sql<string>`substr(${warnings.createdAt}, 1, 10)`, n: count() })
      .from(warnings)
      .where(and(...who, ...between(warnings.createdAt, f)))
      .groupBy(sql`substr(${warnings.createdAt}, 1, 10)`)
      .orderBy(asc(sql`substr(${warnings.createdAt}, 1, 10)`)),
  ]);
  return {
    issued: n(issued?.n),
    removed: n(removed?.manual),
    expired: n(removed?.expired),
    active: n(active?.n),
    byAuthor: byAuthor.map((r) => ({ authorId: r.authorId, n: n(r.n) })),
    byReason: byReason.map((r) => ({ reason: r.reason, n: n(r.n) })),
    byDay: byDay.map((r) => ({ day: r.day, n: n(r.n) })),
  };
}

/** Выговоры участника (все, новые сверху). */
export async function memberWarnings(db: Db, memberId: string, limit = 50) {
  return db
    .select()
    .from(warnings)
    .where(eq(warnings.userId, memberId))
    .orderBy(desc(warnings.id))
    .limit(limit);
}

// ---------------- Баллы ----------------

/** Как бот пишет причину начислений: по ней — тип операции. */
export const POINTS_KIND_SQL = sql<string>`case
  when ${pointsHistory.reason} like 'Контракт #%' then 'contract'
  when ${pointsHistory.reason} like 'Выговор #%' then 'warning'
  else 'manual' end`;

export async function pointsStats(db: Db, p: StatsPeriod, threshold: number | null) {
  const [[bal], byKind, byDay, top, buckets] = await Promise.all([
    db
      .select({
        avg: sql<number>`avg(${users.points})`,
        n: count(),
        below: threshold === null ? sql<number>`0` : sql<number>`sum(${users.points} < ${threshold})`,
      })
      .from(users)
      .where(and(isNull(users.leftAt), isNotNull(users.points))),
    db
      .select({
        kind: POINTS_KIND_SQL,
        plus: sql<number>`coalesce(sum(case when ${pointsHistory.amount} > 0 then ${pointsHistory.amount} end), 0)`,
        minus: sql<number>`coalesce(sum(case when ${pointsHistory.amount} < 0 then ${pointsHistory.amount} end), 0)`,
        n: count(),
      })
      .from(pointsHistory)
      .where(and(...between(pointsHistory.createdAt, p)))
      .groupBy(POINTS_KIND_SQL),
    db
      .select({
        day: sql<string>`substr(${pointsHistory.createdAt}, 1, 10)`,
        plus: sql<number>`coalesce(sum(case when ${pointsHistory.amount} > 0 then ${pointsHistory.amount} end), 0)`,
        minus: sql<number>`coalesce(sum(case when ${pointsHistory.amount} < 0 then ${pointsHistory.amount} end), 0)`,
      })
      .from(pointsHistory)
      .where(and(...between(pointsHistory.createdAt, p)))
      .groupBy(sql`substr(${pointsHistory.createdAt}, 1, 10)`)
      .orderBy(asc(sql`substr(${pointsHistory.createdAt}, 1, 10)`)),
    db
      .select({ memberId: users.discordId, points: users.points })
      .from(users)
      .where(and(isNull(users.leftAt), isNotNull(users.points)))
      .orderBy(desc(users.points))
      .limit(15),
    db
      .select({ bucket: sql<number>`floor(${users.points} / 20) * 20`, n: count() })
      .from(users)
      .where(and(isNull(users.leftAt), isNotNull(users.points)))
      .groupBy(sql`floor(${users.points} / 20) * 20`)
      .orderBy(asc(sql`floor(${users.points} / 20) * 20`)),
  ]);
  return {
    average: bal?.n ? Number(bal.avg) : null,
    people: n(bal?.n),
    below: n(bal?.below),
    byKind: byKind.map((r) => ({ kind: r.kind, plus: n(r.plus), minus: n(r.minus), n: n(r.n) })),
    byDay: byDay.map((r) => ({ day: r.day, plus: n(r.plus), minus: n(r.minus) })),
    top: top.map((r) => ({ memberId: r.memberId, points: n(r.points) })),
    buckets: buckets.map((r) => ({ from: n(r.bucket), n: n(r.n) })),
  };
}

/** Баланс и история операций участника. */
export async function memberPoints(db: Db, memberId: string, limit = 50) {
  const [[user], history] = await Promise.all([
    db
      .select({ points: users.points, leftAt: users.leftAt })
      .from(users)
      .where(eq(users.discordId, memberId)),
    db
      .select({
        id: pointsHistory.id,
        amount: pointsHistory.amount,
        balanceAfter: pointsHistory.balanceAfter,
        reason: pointsHistory.reason,
        authorId: pointsHistory.authorId,
        createdAt: pointsHistory.createdAt,
        kind: POINTS_KIND_SQL,
      })
      .from(pointsHistory)
      .where(eq(pointsHistory.userId, memberId))
      .orderBy(desc(pointsHistory.id))
      .limit(limit),
  ]);
  return { points: user ? user.points : null, hasProfile: !!user, history };
}

/** Участники с делом (для выбора в статистике и ручных операциях). */
export async function listProfiles(db: Db) {
  return db
    .select({ memberId: users.discordId, points: users.points, nick: users.inGameNick })
    .from(users)
    .where(isNull(users.leftAt))
    .orderBy(asc(users.inGameNick));
}

/** Кто пришёл на сервер семьи за период (ID) и сколько ушло (кэш бота семьи). */
export async function familyMovement(db: Db, since: Date) {
  const [joined, [left]] = await Promise.all([
    db
      .select({ discordId: familyMembers.discordId })
      .from(familyMembers)
      .where(and(isNull(familyMembers.leftAt), gte(familyMembers.joinedAt, since))),
    db.select({ n: count() }).from(familyMembers).where(gte(familyMembers.leftAt, since)),
  ]);
  return { joined: joined.map((r) => r.discordId), left: n(left?.n) };
}
