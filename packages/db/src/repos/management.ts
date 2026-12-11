/**
 * Д8 «Руководство EMS» (этап 11, часть 3): сводка по отделам и «Требует внимания». Только чтение; права —
 * на сайте (`emsCan`, объект `management`).
 */
import { and, asc, count, eq, gt, inArray, isNotNull, lte, max, sql } from "drizzle-orm";
import type { Db } from "../client";
import { emsAbsences, emsForms, emsMembers, emsPunishments, emsRoles, emsSubmissions } from "../schema";

const LIST_LIMIT = 20;

/** Отчёты, ждущие решения, по отделу формы: ожидают и на рассмотрении. */
export async function countOpenReportsByDepartment(
  db: Db,
): Promise<{ department: string; status: string; n: number }[]> {
  return db
    .select({ department: emsForms.department, status: emsSubmissions.status, n: count() })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(and(eq(emsForms.rightsObject, "reports"), inArray(emsSubmissions.status, ["pending", "taken"])))
    .groupBy(emsForms.department, emsSubmissions.status);
}

/** Брони отчётов, взятые до `takenBefore` и не решённые (дольше 30 минут). */
export const listStaleReportTakes = (db: Db, takenBefore: Date) =>
  db
    .select({
      id: emsSubmissions.id,
      department: emsForms.department,
      title: emsForms.title,
      authorName: emsSubmissions.authorName,
      reviewerId: emsSubmissions.reviewerId,
      takenAt: emsSubmissions.takenAt,
    })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(
      and(
        eq(emsForms.rightsObject, "reports"),
        eq(emsSubmissions.status, "taken"),
        lte(emsSubmissions.takenAt, takenBefore),
      ),
    )
    .orderBy(asc(emsSubmissions.takenAt))
    .limit(LIST_LIMIT);

/** Взыскания по отделу: на одобрении, действуют, из них с просроченной отработкой. */
export async function countPunishmentsByDepartment(
  db: Db,
): Promise<{ department: string; pending: number; active: number; overdue: number }[]> {
  const rows = await db
    .select({
      department: emsPunishments.department,
      pending: sql<number>`SUM(${emsPunishments.status} = 'pending')`,
      active: sql<number>`SUM(${emsPunishments.status} = 'active')`,
      overdue: sql<number>`SUM(${emsPunishments.status} = 'active' AND ${emsPunishments.overdueAt} IS NOT NULL)`,
    })
    .from(emsPunishments)
    .where(inArray(emsPunishments.status, ["pending", "active"]))
    .groupBy(emsPunishments.department);
  return rows.map((r) => ({
    department: r.department,
    pending: Number(r.pending),
    active: Number(r.active),
    overdue: Number(r.overdue),
  }));
}

/** Действующие взыскания с просроченной отработкой. */
export const listOverduePunishments = (db: Db) =>
  db
    .select({
      id: emsPunishments.id,
      department: emsPunishments.department,
      subjectName: emsPunishments.subjectName,
      overdueAt: emsPunishments.overdueAt,
    })
    .from(emsPunishments)
    .where(and(eq(emsPunishments.status, "active"), isNotNull(emsPunishments.overdueAt)))
    .orderBy(asc(emsPunishments.overdueAt))
    .limit(LIST_LIMIT);

/** Кто сейчас отсутствует (одобренное отсутствие идёт), по отделу. */
export async function countAbsentNow(db: Db, now: Date): Promise<{ department: string; n: number }[]> {
  return db
    .select({ department: emsAbsences.department, n: count() })
    .from(emsAbsences)
    .where(
      and(eq(emsAbsences.status, "approved"), lte(emsAbsences.startsAt, now), gt(emsAbsences.endsAt, now)),
    )
    .groupBy(emsAbsences.department);
}

/** Отпуска HighStaff, ждущие согласований. */
export const listPendingHighStaffAbsences = (db: Db) =>
  db
    .select({
      id: emsAbsences.id,
      department: emsAbsences.department,
      subjectName: emsAbsences.subjectName,
      startsAt: emsAbsences.startsAt,
      endsAt: emsAbsences.endsAt,
    })
    .from(emsAbsences)
    .where(and(eq(emsAbsences.status, "pending"), eq(emsAbsences.highStaff, true)))
    .orderBy(asc(emsAbsences.startsAt))
    .limit(LIST_LIMIT);

/** Ж1: когда сайт последний раз сверял кого-то с сервером EMS (вход человека; null — ни разу). */
export async function lastEmsServerSync(db: Db): Promise<Date | null> {
  const [[m], [r]] = await Promise.all([
    db.select({ at: max(emsMembers.updatedAt) }).from(emsMembers),
    db.select({ at: max(emsRoles.updatedAt) }).from(emsRoles),
  ]);
  const at = [m?.at, r?.at].filter((v): v is Date => v instanceof Date);
  return at.length ? new Date(Math.max(...at.map((d) => d.getTime()))) : null;
}
