/**
 * Общий календарь А2 (этап 11): события людей, согласование, «Пойду», напоминания и выборки для
 * автоматических событий из других таблиц. Права — на сайте (`emsCan`, объект `events`).
 */
import {
  decisionTone,
  CALENDAR_SCOPE_TITLE,
  type CalendarDraft,
  type CalendarScope,
  occurrencesOf,
} from "@shelby/core/site";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import type { Db } from "../client";
import {
  emsAbsences,
  emsExams,
  emsForms,
  emsPunishments,
  emsWorkRequests,
  siteCalendarEvents,
  siteCalendarReminders,
  siteCalendarRsvps,
} from "../schema";
import { notify, settleNotifications } from "./site";

export type CalendarEventRow = typeof siteCalendarEvents.$inferSelect;
export const calendarEventLink = (id: number) => `/calendar/${id}`;
const WEEK_MS = 7 * 24 * 3_600_000;

export const getCalendarEvent = async (db: Db, id: number): Promise<CalendarEventRow | null> =>
  (await db.select().from(siteCalendarEvents).where(eq(siteCalendarEvents.id, id)).limit(1))[0] ?? null;

const values = (d: CalendarDraft) => ({
  title: d.title,
  description: d.description,
  location: d.location,
  startsAt: d.startsAt,
  endsAt: d.endsAt,
  repeatWeekly: d.repeatWeekly,
  repeatUntil: d.repeatUntil,
  scope: d.scope,
  department: d.department ?? "",
});

/** Кому видно событие — для текста уведомления. */
const scopeText = (e: { scope: string; department: string }) =>
  e.scope === "department"
    ? `отдел ${e.department}`
    : (CALENDAR_SCOPE_TITLE[e.scope as CalendarScope] ?? e.scope).toLowerCase();

/**
 * Новое событие. pending — предложено: согласующим (reviewers, без автора) уходит уведомление.
 */
export async function createCalendarEvent(
  db: Db,
  input: {
    draft: CalendarDraft;
    status: "published" | "pending";
    authorId: string;
    authorName: string;
    reviewers?: readonly string[];
  },
  now = new Date(),
): Promise<CalendarEventRow> {
  const [res] = await db.insert(siteCalendarEvents).values({
    ...values(input.draft),
    status: input.status,
    authorId: input.authorId,
    authorName: input.authorName,
    createdAt: now,
    updatedAt: now,
  });
  const row = (await getCalendarEvent(db, res.insertId))!;
  if (input.status === "pending") await notifyReviewers(db, row, input.reviewers ?? [], now);
  return row;
}

async function notifyReviewers(db: Db, e: CalendarEventRow, reviewers: readonly string[], now: Date) {
  const to = reviewers.filter((r) => r !== e.authorId);
  if (!to.length) return;
  await notify(
    db,
    {
      recipients: to,
      category: "calendar",
      group: "rv_events",
      title: `Событие на согласование: ${e.title}`,
      body: `${e.authorName} предлагает событие (${scopeText(e)}).`,
      link: calendarEventLink(e.id),
      dedupeKey: `cal:${e.id}:review:${e.updatedAt.getTime()}`,
    },
    now,
  );
}

/**
 * Правка события. status — каким оно станет: автор без права публикации снова отправляет на
 * согласование (решение сбрасывается). Отменённое не правится.
 */
export async function updateCalendarEvent(
  db: Db,
  input: {
    id: number;
    draft: CalendarDraft;
    status: "published" | "pending";
    reviewers?: readonly string[];
  },
  now = new Date(),
): Promise<CalendarEventRow | "missing"> {
  const [res] = await db
    .update(siteCalendarEvents)
    .set({
      ...values(input.draft),
      status: input.status,
      ...(input.status === "pending" ? { decidedBy: null, decidedAt: null, decisionComment: null } : {}),
      updatedAt: now,
    })
    .where(and(eq(siteCalendarEvents.id, input.id), ne(siteCalendarEvents.status, "cancelled")));
  if (!res.affectedRows) return "missing";
  const row = (await getCalendarEvent(db, input.id))!;
  if (input.status === "pending") await notifyReviewers(db, row, input.reviewers ?? [], now);
  return row;
}

/** Согласовать или отклонить предложенное событие; автору — уведомление. */
export async function decideCalendarEvent(
  db: Db,
  input: { id: number; approve: boolean; comment: string; actorId: string },
  now = new Date(),
): Promise<CalendarEventRow | "missing"> {
  const [res] = await db
    .update(siteCalendarEvents)
    .set({
      status: input.approve ? "published" : "rejected",
      decidedBy: input.actorId,
      decidedAt: now,
      decisionComment: input.comment || null,
      updatedAt: now,
    })
    .where(and(eq(siteCalendarEvents.id, input.id), eq(siteCalendarEvents.status, "pending")));
  if (!res.affectedRows) return "missing";
  await settleNotifications(db, { prefixes: [`cal:${input.id}:review:`] }, now);
  const row = (await getCalendarEvent(db, input.id))!;
  await notify(
    db,
    {
      recipients: [row.authorId],
      category: "calendar",
      group: "mine_events",
      tone: decisionTone(input.approve),
      title: input.approve ? `Событие опубликовано: ${row.title}` : `Событие не согласовано: ${row.title}`,
      body: input.approve
        ? `Видно: ${scopeText(row)}.${input.comment ? `\n${input.comment}` : ""}`
        : `Причина: ${input.comment}`,
      link: calendarEventLink(row.id),
      dedupeKey: `cal:${row.id}:decided:${now.getTime()}`,
    },
    now,
  );
  return row;
}

/** Отменить событие; кто отметил «Пойду» — уведомление (отключаемое, «Календарь»). */
export async function cancelCalendarEvent(
  db: Db,
  input: { id: number; actorId: string },
  now = new Date(),
): Promise<CalendarEventRow | "missing"> {
  const [res] = await db
    .update(siteCalendarEvents)
    .set({ status: "cancelled", cancelledBy: input.actorId, updatedAt: now })
    .where(
      and(eq(siteCalendarEvents.id, input.id), inArray(siteCalendarEvents.status, ["published", "pending"])),
    );
  if (!res.affectedRows) return "missing";
  await settleNotifications(db, { prefixes: [`cal:${input.id}:review:`] }, now);
  const row = (await getCalendarEvent(db, input.id))!;
  const going = (await listCalendarRsvps(db, row.id)).map((r) => r.userId).filter((u) => u !== input.actorId);
  if (going.length)
    await notify(
      db,
      {
        recipients: going,
        category: "calendar",
        group: "calendar",
        title: `Событие отменено: ${row.title}`,
        body: "Вы отмечали «Пойду».",
        link: calendarEventLink(row.id),
        dedupeKey: `cal:${row.id}:cancelled`,
      },
      now,
    );
  return row;
}

/**
 * События, разы которых могут попасть в период: опубликованные, плюс свои на согласовании и
 * отклонённые (видит только автор). Видимость отдела и EMS проверяет сайт; личные чужие сюда не
 * попадают, гостю (viewerId null) — только открытые.
 */
export async function listCalendarEvents(
  db: Db,
  from: Date,
  to: Date,
  viewerId: string | null,
  /** Чужие личные события — техадминистратору (№77). */
  personal = false,
): Promise<CalendarEventRow[]> {
  const rows = await db
    .select()
    .from(siteCalendarEvents)
    .where(
      and(
        lt(siteCalendarEvents.startsAt, to),
        or(
          gt(siteCalendarEvents.endsAt, from),
          and(
            eq(siteCalendarEvents.repeatWeekly, true),
            or(
              isNull(siteCalendarEvents.repeatUntil),
              gte(siteCalendarEvents.repeatUntil, new Date(from.getTime() - WEEK_MS)),
            ),
          ),
        ),
        viewerId
          ? or(
              and(
                eq(siteCalendarEvents.status, "published"),
                personal ? undefined : ne(siteCalendarEvents.scope, "personal"),
              ),
              and(
                eq(siteCalendarEvents.authorId, viewerId),
                inArray(siteCalendarEvents.status, ["published", "pending", "rejected"]),
              ),
            )
          : and(eq(siteCalendarEvents.status, "published"), eq(siteCalendarEvents.scope, "open")),
      ),
    )
    .orderBy(asc(siteCalendarEvents.startsAt));
  return rows.filter((e) => occurrencesOf(e, from, to).length > 0);
}

/** Предложенные события, ждущие согласования (права — на сайте). */
export const listPendingCalendarEvents = (db: Db): Promise<CalendarEventRow[]> =>
  db
    .select()
    .from(siteCalendarEvents)
    .where(eq(siteCalendarEvents.status, "pending"))
    .orderBy(asc(siteCalendarEvents.createdAt))
    .limit(200);

/** Свои предложения: на согласовании и отклонённые, свежие сверху. */
export const listMyCalendarProposals = (db: Db, authorId: string): Promise<CalendarEventRow[]> =>
  db
    .select()
    .from(siteCalendarEvents)
    .where(
      and(
        eq(siteCalendarEvents.authorId, authorId),
        inArray(siteCalendarEvents.status, ["pending", "rejected"]),
      ),
    )
    .orderBy(desc(siteCalendarEvents.updatedAt))
    .limit(50);

// ---------------- «Пойду» ----------------

export const listCalendarRsvps = (db: Db, eventId: number) =>
  db
    .select()
    .from(siteCalendarRsvps)
    .where(eq(siteCalendarRsvps.eventId, eventId))
    .orderBy(asc(siteCalendarRsvps.createdAt));

/** На какие из событий человек отметил «Пойду». */
export async function myCalendarRsvps(
  db: Db,
  userId: string,
  eventIds: readonly number[],
): Promise<Set<number>> {
  if (!eventIds.length) return new Set();
  const rows = await db
    .select({ eventId: siteCalendarRsvps.eventId })
    .from(siteCalendarRsvps)
    .where(and(eq(siteCalendarRsvps.userId, userId), inArray(siteCalendarRsvps.eventId, [...eventIds])));
  return new Set(rows.map((r) => r.eventId));
}

/** «Пойду» или «Не пойду». Отказ снимает и напоминания (если это не автор). */
export async function setCalendarRsvp(
  db: Db,
  input: { eventId: number; userId: string; userName: string; going: boolean; author: boolean },
  now = new Date(),
): Promise<void> {
  if (input.going) {
    await db
      .insert(siteCalendarRsvps)
      .ignore()
      .values({ eventId: input.eventId, userId: input.userId, userName: input.userName, createdAt: now });
    return;
  }
  await db
    .delete(siteCalendarRsvps)
    .where(and(eq(siteCalendarRsvps.eventId, input.eventId), eq(siteCalendarRsvps.userId, input.userId)));
  if (!input.author)
    await db
      .delete(siteCalendarReminders)
      .where(
        and(eq(siteCalendarReminders.eventId, input.eventId), eq(siteCalendarReminders.userId, input.userId)),
      );
}

// ---------------- Напоминания ----------------

/** Напоминания человека по событиям: id → минуты. */
export async function myCalendarReminders(
  db: Db,
  userId: string,
  eventIds: readonly number[],
): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  if (!eventIds.length) return out;
  const rows = await db
    .select()
    .from(siteCalendarReminders)
    .where(
      and(eq(siteCalendarReminders.userId, userId), inArray(siteCalendarReminders.eventId, [...eventIds])),
    )
    .orderBy(asc(siteCalendarReminders.minutes));
  for (const r of rows) out.set(r.eventId, [...(out.get(r.eventId) ?? []), r.minutes]);
  return out;
}

/** Заменить напоминания человека о событии. */
export async function setCalendarReminders(
  db: Db,
  input: { eventId: number; userId: string; minutes: readonly number[] },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(siteCalendarReminders)
      .where(
        and(eq(siteCalendarReminders.eventId, input.eventId), eq(siteCalendarReminders.userId, input.userId)),
      );
    if (input.minutes.length)
      await tx
        .insert(siteCalendarReminders)
        .values(input.minutes.map((minutes) => ({ eventId: input.eventId, userId: input.userId, minutes })));
  });
}

/** Окно, в котором бот ещё отправит пропущенное напоминание (перезапуск, сбой). */
const REMIND_GRACE_MS = 10 * 60_000;

/**
 * Напоминания о событиях (бот EMS, раз в минуту): каждому, кто поставил, за выбранное время до каждого
 * раза опубликованного события. Один раз на раз и время (dedupe); отключаемое — «Напоминания календаря».
 */
export async function remindCalendarEvents(db: Db, now = new Date()): Promise<number> {
  const rows = await db
    .select({ r: siteCalendarReminders, e: siteCalendarEvents })
    .from(siteCalendarReminders)
    .innerJoin(siteCalendarEvents, eq(siteCalendarEvents.id, siteCalendarReminders.eventId))
    .where(eq(siteCalendarEvents.status, "published"));
  let sent = 0;
  for (const { r, e } of rows) {
    const lead = r.minutes * 60_000;
    const from = new Date(now.getTime() + lead - REMIND_GRACE_MS);
    const to = new Date(now.getTime() + lead + 1);
    for (const o of occurrencesOf(e, from, to)) {
      const at = o.start.getTime();
      if (at <= now.getTime() || at < from.getTime() || at >= to.getTime()) continue;
      const left = Math.max(1, Math.round((at - now.getTime()) / 60_000));
      const when = left >= 120 ? `через ${Math.round(left / 60)} ч` : `через ${left} мин`;
      sent += await notify(
        db,
        {
          recipients: [r.userId],
          category: "calendar",
          group: "calendar",
          title: `${e.title} — ${when}`,
          body: e.location ? `Место: ${e.location}` : "Напоминание календаря.",
          link: calendarEventLink(e.id),
          dedupeKey: `cal:${e.id}:${at}:${r.minutes}`,
        },
        now,
      );
    }
  }
  return sent;
}

// ---------------- Автоматические события ----------------

/** Отделы, где опубликован недельник ("" — High Staff). */
export async function listWeeklyDepartments(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ department: emsForms.department })
    .from(emsForms)
    .where(
      and(
        eq(emsForms.rightsObject, "reports"),
        eq(emsForms.reportKind, "weekly"),
        isNotNull(emsForms.publishedVersion),
        isNull(emsForms.archivedAt),
      ),
    );
  return rows.map((r) => r.department);
}

/**
 * Отпуска и перерывы в периоде: свои (кроме отклонённых и отменённых) и одобренные в отделах
 * departments (undefined — во всех; права решает сайт).
 */
export async function listCalendarAbsences(
  db: Db,
  from: Date,
  to: Date,
  f: { subjectId: string; departments?: readonly string[] },
) {
  const time = and(lt(emsAbsences.startsAt, to), gt(emsAbsences.endsAt, from));
  const own = and(
    eq(emsAbsences.subjectId, f.subjectId),
    inArray(emsAbsences.status, ["pending", "approved"]),
  );
  const others =
    f.departments === undefined
      ? eq(emsAbsences.status, "approved")
      : f.departments.length
        ? and(eq(emsAbsences.status, "approved"), inArray(emsAbsences.department, [...f.departments]))
        : undefined;
  return db
    .select()
    .from(emsAbsences)
    .where(and(time, others ? or(own, others) : own))
    .orderBy(asc(emsAbsences.startsAt))
    .limit(500);
}

/** Сроки отработок действующих взысканий в периоде — наказанному и тому, кто выдал. */
export const listCalendarWorkoffs = (db: Db, from: Date, to: Date, userId: string) =>
  db
    .select()
    .from(emsPunishments)
    .where(
      and(
        eq(emsPunishments.status, "active"),
        gte(emsPunishments.dueAt, from),
        lt(emsPunishments.dueAt, to),
        or(eq(emsPunishments.subjectId, userId), eq(emsPunishments.authorId, userId)),
      ),
    )
    .orderBy(asc(emsPunishments.dueAt))
    .limit(200);

/** Назначенные экзамены и лекции в периоде — сдающему и экзаменатору. */
export const listCalendarExams = (db: Db, from: Date, to: Date, userId: string) =>
  db
    .select()
    .from(emsExams)
    .where(
      and(
        eq(emsExams.status, "scheduled"),
        gte(emsExams.scheduledAt, from),
        lt(emsExams.scheduledAt, to),
        or(eq(emsExams.subjectId, userId), eq(emsExams.examinerId, userId)),
      ),
    )
    .orderBy(asc(emsExams.scheduledAt))
    .limit(200);

/** Сроки ответа на открытые запросы о работе в периоде — сотруднику и инициатору. */
export const listCalendarWorkRequests = (db: Db, from: Date, to: Date, userId: string) =>
  db
    .select()
    .from(emsWorkRequests)
    .where(
      and(
        eq(emsWorkRequests.status, "open"),
        gte(emsWorkRequests.dueAt, from),
        lt(emsWorkRequests.dueAt, to),
        or(eq(emsWorkRequests.subjectId, userId), eq(emsWorkRequests.initiatorId, userId)),
      ),
    )
    .orderBy(asc(emsWorkRequests.dueAt))
    .limit(200);
