/**
 * Раздел семьи для участников (этап 13, Е2–Е6): кабинет, свои контракты и выплаты, рейтинг, игры,
 * состав и история. Только данные бота семьи — второй системы нет. Время в таблицах бота — ISO МСК
 * (`nowIso`), границы сравниваются строками в том же формате.
 */
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import {
  contractPayouts as payouts,
  contractReports as reports,
  familyMembers,
  gameEvents,
  gameParticipants,
  nicknameHistory,
  scoinAccounts,
  users,
  warnings,
} from "../schema";

const n = (v: unknown) => Number(v ?? 0);

/** Сводка участника: баллы, выговоры, контракты (за период и всего), к выплате, SCoin. */
export async function famqMemberSummary(db: Db, memberId: string, since: Date) {
  const s = nowIso(since);
  const [[user], [warns], [period], [money], [scoin]] = await Promise.all([
    db
      .select({
        points: users.points,
        nick: users.inGameNick,
        joinedAt: users.joinedAt,
        static: users.static,
      })
      .from(users)
      .where(eq(users.discordId, memberId)),
    db
      .select({ n: count() })
      .from(warnings)
      .where(and(eq(warnings.userId, memberId), eq(warnings.active, 1))),
    db
      .select({
        submitted: count(),
        approved: sql<number>`sum(${reports.status} = 'APPROVED')`,
        sum: sql<number>`coalesce(sum(case when ${reports.status} = 'APPROVED' then ${reports.totalAmount} end), 0)`,
      })
      .from(reports)
      .where(and(eq(reports.memberId, memberId), gte(reports.createdAt, s))),
    db
      .select({
        pending: sql<number>`coalesce(sum(case when ${reports.status} = 'PENDING' then ${reports.totalAmount} end), 0)`,
        accrued: sql<number>`coalesce(sum(case when ${reports.status} = 'APPROVED' and ${reports.paid} = 0 then ${reports.totalAmount} end), 0)`,
        paid: sql<number>`coalesce(sum(case when ${reports.status} = 'APPROVED' and ${reports.paid} = 1 then ${reports.totalAmount} end), 0)`,
      })
      .from(reports)
      .where(eq(reports.memberId, memberId)),
    db
      .select({ balance: scoinAccounts.balance })
      .from(scoinAccounts)
      .where(eq(scoinAccounts.userId, memberId)),
  ]);
  return {
    points: user ? user.points : null,
    nick: user?.nick ?? null,
    static: user?.static ?? null,
    joinedAt: user?.joinedAt ?? null,
    activeWarnings: n(warns?.n),
    period: { submitted: n(period?.submitted), approved: n(period?.approved), sum: n(period?.sum) },
    money: { pending: n(money?.pending), accrued: n(money?.accrued), paid: n(money?.paid) },
    scoin: scoin ? n(scoin.balance) : null,
  };
}

/** Выплаты участника: по одной строке на выплату (сумма его отчётов в ней). */
export async function famqMemberPayouts(db: Db, memberId: string, limit = 50) {
  const rows = await db
    .select({
      payoutId: payouts.id,
      createdAt: payouts.createdAt,
      actorId: payouts.actorId,
      reports: count(),
      sum: sql<number>`coalesce(sum(${reports.totalAmount}), 0)`,
    })
    .from(reports)
    .innerJoin(payouts, eq(reports.payoutId, payouts.id))
    .where(and(eq(reports.memberId, memberId), eq(reports.status, "APPROVED")))
    .groupBy(payouts.id, payouts.createdAt, payouts.actorId)
    .orderBy(desc(payouts.id))
    .limit(limit);
  return rows.map((r) => ({ ...r, reports: n(r.reports), sum: n(r.sum) }));
}

/**
 * Рейтинг по контрактам: сумма одобренных отчётов (по дате рассмотрения) за период. Только участники,
 * которые сейчас на сервере семьи или есть в кэше; ушедших с сервера сайт отсеет сам.
 */
export async function famqContractRating(db: Db, since: Date | null, limit = 100) {
  const where = [eq(reports.status, "APPROVED"), isNotNull(reports.reviewedAt)];
  if (since) where.push(gte(reports.reviewedAt, nowIso(since)));
  const rows = await db
    .select({
      memberId: reports.memberId,
      reports: count(),
      sum: sql<number>`coalesce(sum(${reports.totalAmount}), 0)`,
    })
    .from(reports)
    .where(and(...where))
    .groupBy(reports.memberId)
    .orderBy(sql`coalesce(sum(${reports.totalAmount}), 0) desc`, sql`count(*) desc`)
    .limit(limit);
  return rows.map((r) => ({ memberId: r.memberId, reports: n(r.reports), sum: n(r.sum) }));
}

export type FamqGameEvent = typeof gameEvents.$inferSelect & { participants: string[] };

/**
 * Анонсы игр с участниками. upcoming — запланированные и идущие (по времени начала), иначе прошедшие
 * (завершённые и отменённые, новые сверху).
 */
export async function famqGameEvents(db: Db, upcoming: boolean, limit = 30): Promise<FamqGameEvent[]> {
  const live = inArray(gameEvents.status, ["SCHEDULED", "STARTED"]);
  const rows = await db
    .select()
    .from(gameEvents)
    .where(upcoming ? live : inArray(gameEvents.status, ["FINISHED", "DELETED", "CANCELLED"]))
    .orderBy(upcoming ? asc(gameEvents.startsAt) : desc(gameEvents.startsAt))
    .limit(limit);
  return withParticipants(db, rows);
}

/** Анонсы игр, начинающиеся в [from, to) — для календаря (фильтр «Shelby»). Отменённые не берутся. */
export async function famqGameEventsBetween(db: Db, from: Date, to: Date): Promise<FamqGameEvent[]> {
  const rows = await db
    .select()
    .from(gameEvents)
    .where(
      and(
        gte(gameEvents.startsAt, nowIso(from)),
        lt(gameEvents.startsAt, nowIso(to)),
        or(
          inArray(gameEvents.status, ["SCHEDULED", "STARTED", "FINISHED"]),
          and(eq(gameEvents.status, "DELETED"), isNotNull(gameEvents.finishedAt)),
        ),
      ),
    )
    .orderBy(asc(gameEvents.startsAt));
  return withParticipants(db, rows);
}

async function withParticipants(db: Db, rows: (typeof gameEvents.$inferSelect)[]): Promise<FamqGameEvent[]> {
  if (!rows.length) return [];
  const parts = await db
    .select({ eventId: gameParticipants.eventId, userId: gameParticipants.userId })
    .from(gameParticipants)
    .where(
      inArray(
        gameParticipants.eventId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(gameParticipants.joinedAt));
  const by = new Map<number, string[]>();
  for (const p of parts) by.set(p.eventId, [...(by.get(p.eventId) ?? []), p.userId]);
  return rows.map((r) => ({ ...r, participants: by.get(r.id) ?? [] }));
}

/** Смены ника участника (журнал бота), новые сверху. */
export async function famqNickHistory(db: Db, memberId: string, limit = 30) {
  return db
    .select()
    .from(nicknameHistory)
    .where(eq(nicknameHistory.userId, memberId))
    .orderBy(desc(nicknameHistory.id))
    .limit(limit);
}

/** Кто пришёл на сервер семьи и кто ушёл с него с момента since (кэш бота семьи), новые сверху. */
export async function famqMovement(db: Db, since: Date, limit = 100) {
  return db
    .select({
      discordId: familyMembers.discordId,
      username: familyMembers.username,
      globalName: familyMembers.globalName,
      serverNick: familyMembers.serverNick,
      joinedAt: familyMembers.joinedAt,
      leftAt: familyMembers.leftAt,
    })
    .from(familyMembers)
    .where(or(gte(familyMembers.joinedAt, since), gte(familyMembers.leftAt, since)))
    .orderBy(
      sql`greatest(coalesce(${familyMembers.joinedAt}, '1970-01-01'), coalesce(${familyMembers.leftAt}, '1970-01-01')) desc`,
    )
    .limit(limit);
}

/** Дела участников (users): Static, игровой ник, дата приёма — для состава. */
export async function famqProfiles(db: Db, ids: readonly string[]) {
  if (!ids.length) return [];
  return db
    .select({
      discordId: users.discordId,
      nick: users.inGameNick,
      static: users.static,
      joinedAt: users.joinedAt,
      points: users.points,
    })
    .from(users)
    .where(and(inArray(users.discordId, [...ids]), isNull(users.leftAt)));
}
