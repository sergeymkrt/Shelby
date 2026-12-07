/**
 * Контроль работы (Д6, Г5в): отчёты после брифинга, запросы «проделанной работы» и ответы на них.
 * Переходы — под блокировкой строки (SELECT … FOR UPDATE). Решения и запросы — в журнал служебных
 * действий (ems_actions). Просрочку ответа помечает бот EMS (flagOverdueWorkRequests); взыскание
 * само не выдаётся — инициатор получает уведомление и решает сам.
 */
import { decisionTone, isTakeStale, workActionKey, workRequestActionKey } from "@shelby/core/site";
import { and, count, desc, eq, inArray, isNotNull, isNull, like, lte, or, type SQL, sql } from "drizzle-orm";
import type { Db } from "../client";
import { emsWorkReports, emsWorkRequests } from "../schema";
import { recordEmsAction } from "./actions";
import { notify, settleNotifications } from "./site";

export type EmsWorkReportRow = typeof emsWorkReports.$inferSelect;
export type EmsWorkRequestRow = typeof emsWorkRequests.$inferSelect;

const reportLink = (id: number) => `/ems/work/control/${id}`;
const REQUESTS_LINK = "/ems/work/control?kind=request&tab=requests";
const MY_LINK = "/ems/me/work";
const KIND_TITLE: Record<string, string> = {
  briefing: "Отчёт после брифинга",
  request: "Отчёт о проделанной работе",
};
const title = (r: { id: number; kind: string; authorName: string }) =>
  `${KIND_TITLE[r.kind] ?? "Отчёт"} №${r.id} — ${r.authorName}`;

export const getEmsWorkReport = async (db: Db, id: number): Promise<EmsWorkReportRow | null> =>
  (await db.select().from(emsWorkReports).where(eq(emsWorkReports.id, id)))[0] ?? null;

export const getEmsWorkRequest = async (db: Db, id: number): Promise<EmsWorkRequestRow | null> =>
  (await db.select().from(emsWorkRequests).where(eq(emsWorkRequests.id, id)))[0] ?? null;

interface Author {
  authorId: string;
  authorName: string;
  staticId: string | null;
  department: string;
  rank: number | null;
}

/** Отчёт после брифинга: сразу «Ожидает», организатору — уведомление. */
export async function createEmsBriefingReport(
  db: Db,
  input: Author & {
    organizerId: string;
    organizerName: string;
    periodFrom: Date;
    periodTo: Date;
    work: string;
    evidence: string;
  },
  now = new Date(),
): Promise<EmsWorkReportRow> {
  return db.transaction(async (tx) => {
    const [res] = await tx.insert(emsWorkReports).values({
      kind: "briefing",
      requestId: null,
      authorId: input.authorId,
      authorName: input.authorName.slice(0, 100),
      staticId: input.staticId,
      department: input.department,
      rank: input.rank,
      organizerId: input.organizerId,
      organizerName: input.organizerName.slice(0, 100),
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      work: input.work,
      evidence: input.evidence,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });
    const id = Number(res.insertId);
    await notify(
      tx,
      {
        recipients: [input.organizerId],
        category: "discipline",
        title: `Отчёт после брифинга №${id} — ${input.authorName}`,
        body: "Вы указаны организатором. Отчёт ждёт проверки.",
        link: reportLink(id),
        dedupeKey: `work:${id}:new`,
      },
      now,
    );
    return (await getEmsWorkReport(tx, id))!;
  });
}

/** Запросить проделанную работу: сотруднику — уведомление со сроком, инициатору — действие в журнал. */
export async function createEmsWorkRequest(
  db: Db,
  input: {
    subjectId: string;
    subjectName: string;
    staticId: string | null;
    department: string;
    initiatorId: string;
    initiatorName: string;
    periodFrom: Date;
    periodTo: Date;
    note: string;
    dueAt: Date;
    /** «ДД.ММ ЧЧ:ММ — ЧЧ:ММ МСК» для текста уведомления. */
    periodText: string;
    dueText: string;
  },
  now = new Date(),
): Promise<EmsWorkRequestRow> {
  return db.transaction(async (tx) => {
    const [res] = await tx.insert(emsWorkRequests).values({
      subjectId: input.subjectId,
      subjectName: input.subjectName.slice(0, 100),
      staticId: input.staticId,
      department: input.department,
      initiatorId: input.initiatorId,
      initiatorName: input.initiatorName.slice(0, 100),
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      note: input.note.slice(0, 1000),
      dueAt: input.dueAt,
      status: "open",
      createdAt: now,
      updatedAt: now,
    });
    const id = Number(res.insertId);
    await recordEmsAction(
      tx,
      {
        actorId: input.initiatorId,
        kind: "work_request",
        objectKey: workRequestActionKey(id),
        result: "requested",
        subjectId: input.subjectId,
        department: input.department,
        summary: `Запрос работы №${id} — ${input.subjectName}`,
        link: REQUESTS_LINK,
      },
      now,
    );
    await notify(
      tx,
      {
        recipients: [input.subjectId],
        category: "discipline",
        title: `Запрос проделанной работы от ${input.initiatorName}`,
        body: `Период: ${input.periodText}. Ответьте отчётом до ${input.dueText}.${input.note ? ` ${input.note}` : ""}`,
        link: MY_LINK,
        dedupeKey: `work-request:${id}:new`,
      },
      now,
    );
    return (await getEmsWorkRequest(tx, id))!;
  });
}

/** Отменить запрос, на который ещё не ответили. */
export async function cancelEmsWorkRequest(
  db: Db,
  input: { id: number; actorId: string },
  now = new Date(),
): Promise<EmsWorkRequestRow | "status"> {
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(emsWorkRequests).where(eq(emsWorkRequests.id, input.id)).for("update");
    if (!r || r.status !== "open") return "status";
    await tx
      .update(emsWorkRequests)
      .set({ status: "cancelled", cancelledBy: input.actorId, updatedAt: now })
      .where(eq(emsWorkRequests.id, r.id));
    await settleNotifications(
      tx,
      { keys: [`work-request:${r.id}:new`, `work-request:${r.id}:overdue`] },
      now,
    );
    await notify(
      tx,
      {
        recipients: [r.subjectId],
        category: "discipline",
        title: `Запрос проделанной работы №${r.id} отменён`,
        body: "Отвечать не нужно.",
        link: MY_LINK,
        dedupeKey: `work-request:${r.id}:cancel`,
      },
      now,
    );
    return (await getEmsWorkRequest(tx, r.id))!;
  });
}

/**
 * Ответ на запрос: отчёт с периодом запроса, организатор — инициатор. Ответ после срока принимается
 * с пометкой «Поздно». "status" — запрос не открыт или не этому сотруднику.
 */
export async function answerEmsWorkRequest(
  db: Db,
  input: Omit<Author, "authorId"> & { requestId: number; authorId: string; work: string; evidence: string },
  now = new Date(),
): Promise<EmsWorkReportRow | "status"> {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(emsWorkRequests)
      .where(eq(emsWorkRequests.id, input.requestId))
      .for("update");
    if (!r || r.status !== "open" || r.subjectId !== input.authorId) return "status";
    const late = now.getTime() >= r.dueAt.getTime();
    const [res] = await tx.insert(emsWorkReports).values({
      kind: "request",
      requestId: r.id,
      authorId: input.authorId,
      authorName: input.authorName.slice(0, 100),
      staticId: input.staticId,
      department: input.department,
      rank: input.rank,
      organizerId: r.initiatorId,
      organizerName: r.initiatorName,
      periodFrom: r.periodFrom,
      periodTo: r.periodTo,
      work: input.work,
      evidence: input.evidence,
      status: "pending",
      late,
      createdAt: now,
      updatedAt: now,
    });
    const id = Number(res.insertId);
    await tx
      .update(emsWorkRequests)
      .set({ status: "answered", reportId: id, updatedAt: now })
      .where(eq(emsWorkRequests.id, r.id));
    await settleNotifications(
      tx,
      { keys: [`work-request:${r.id}:new`, `work-request:${r.id}:overdue`] },
      now,
    );
    await notify(
      tx,
      {
        recipients: [r.initiatorId],
        category: "discipline",
        title: `Ответ на запрос работы — ${input.authorName}`,
        body: late ? "Ответ пришёл после срока. Отчёт ждёт проверки." : "Отчёт ждёт проверки.",
        link: reportLink(id),
        dedupeKey: `work:${id}:new`,
      },
      now,
    );
    return (await getEmsWorkReport(tx, id))!;
  });
}

/** Взять отчёт на проверку (бронь 30 минут) или снять свою бронь; force — снять чужую (руководство). */
export async function takeEmsWorkReport(
  db: Db,
  input: { id: number; actorId: string; release: boolean; force?: boolean },
  now = new Date(),
): Promise<EmsWorkReportRow | "status" | "taken"> {
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(emsWorkReports).where(eq(emsWorkReports.id, input.id)).for("update");
    if (!r || r.status !== "pending") return "status";
    const busy = r.takenBy !== null && r.takenBy !== input.actorId && !isTakeStale(r.takenAt, now);
    if (busy && !input.force) return "taken";
    if (input.release && !busy && r.takenBy !== input.actorId && !input.force) return "status";
    await tx
      .update(emsWorkReports)
      .set(
        input.release
          ? { takenBy: null, takenAt: null, updatedAt: now }
          : { takenBy: input.actorId, takenAt: now, updatedAt: now },
      )
      .where(eq(emsWorkReports.id, r.id));
    return (await getEmsWorkReport(tx, r.id))!;
  });
}

/**
 * Принять или отклонить (с причиной). Чужая живая бронь мешает решению. Отклонённый ответ на запрос —
 * уведомление инициатору (если решал не он): дальше он сам решает, создавать ли взыскание.
 */
export async function decideEmsWorkReport(
  db: Db,
  input: { id: number; actorId: string; approve: boolean; comment: string | null },
  now = new Date(),
): Promise<EmsWorkReportRow | "status" | "taken"> {
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(emsWorkReports).where(eq(emsWorkReports.id, input.id)).for("update");
    if (!r || r.status !== "pending") return "status";
    if (r.takenBy !== null && r.takenBy !== input.actorId && !isTakeStale(r.takenAt, now)) return "taken";
    const status = input.approve ? "approved" : "rejected";
    await tx
      .update(emsWorkReports)
      .set({
        status,
        takenBy: null,
        takenAt: null,
        decidedBy: input.actorId,
        decidedAt: now,
        decisionComment: input.comment?.slice(0, 1000) ?? null,
        updatedAt: now,
      })
      .where(eq(emsWorkReports.id, r.id));
    await settleNotifications(tx, { keys: [`work:${r.id}:new`] }, now);
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "work_review",
        objectKey: workActionKey(r.id),
        result: status,
        subjectId: r.authorId,
        department: r.department,
        summary: title(r),
        link: reportLink(r.id),
      },
      now,
    );
    await notify(
      tx,
      {
        recipients: [r.authorId],
        category: "discipline",
        tone: decisionTone(input.approve),
        title: `${KIND_TITLE[r.kind] ?? "Отчёт"} №${r.id}: ${input.approve ? "принят" : "отклонён"}`,
        body: input.comment ?? (input.approve ? "Отчёт принят." : "Отчёт отклонён."),
        link: MY_LINK,
        dedupeKey: `work:${r.id}:${status}`,
      },
      now,
    );
    if (!input.approve && r.kind === "request" && r.organizerId !== input.actorId)
      await notify(
        tx,
        {
          recipients: [r.organizerId],
          category: "discipline",
          tone: "bad",
          title: `Ответ на запрос работы отклонён — ${r.authorName}`,
          body: "Решите, создавать ли взыскание.",
          link: reportLink(r.id),
          dedupeKey: `work:${r.id}:rejected-initiator`,
        },
        now,
      );
    return (await getEmsWorkReport(tx, r.id))!;
  });
}

// ---------------- Списки ----------------

export interface WorkReportFilters {
  ids?: readonly number[];
  kind?: string;
  /** pending | approved | rejected | decided (принят или отклонён). */
  status?: string;
  /** Только где человек организатор или инициатор. */
  organizerId?: string;
  authorId?: string;
  /** Взятые этим человеком (живая бронь — проверяет страница). */
  takenBy?: string;
  /** Взятые кем-либо. */
  taken?: boolean;
  decidedBy?: string;
  /** Имя, Static, отдел или организатор. */
  q?: string;
  limit?: number;
}

const clean = (q: string | undefined) => q?.trim().replace(/[%_\\]/g, "") ?? "";

export async function listEmsWorkReports(db: Db, f: WorkReportFilters = {}) {
  const q = clean(f.q);
  const status: SQL | undefined =
    f.status === "decided"
      ? inArray(emsWorkReports.status, ["approved", "rejected"])
      : f.status
        ? eq(emsWorkReports.status, f.status)
        : undefined;
  return db
    .select()
    .from(emsWorkReports)
    .where(
      and(
        f.ids ? (f.ids.length ? inArray(emsWorkReports.id, [...f.ids]) : sql`false`) : undefined,
        f.kind ? eq(emsWorkReports.kind, f.kind) : undefined,
        status,
        f.organizerId ? eq(emsWorkReports.organizerId, f.organizerId) : undefined,
        f.authorId ? eq(emsWorkReports.authorId, f.authorId) : undefined,
        f.takenBy ? eq(emsWorkReports.takenBy, f.takenBy) : undefined,
        f.taken ? isNotNull(emsWorkReports.takenBy) : undefined,
        f.decidedBy ? eq(emsWorkReports.decidedBy, f.decidedBy) : undefined,
        q
          ? or(
              like(emsWorkReports.authorName, `%${q}%`),
              like(emsWorkReports.organizerName, `%${q}%`),
              eq(emsWorkReports.staticId, q),
              eq(emsWorkReports.department, q.toUpperCase()),
            )
          : undefined,
      ),
    )
    .orderBy(desc(emsWorkReports.id))
    .limit(f.limit ?? 100);
}

export interface WorkRequestFilters {
  subjectId?: string;
  initiatorId?: string;
  /** waiting (ждёт ответа, в том числе просроченные) | overdue | answered | cancelled. */
  phase?: string;
  q?: string;
  limit?: number;
}

export async function listEmsWorkRequests(db: Db, f: WorkRequestFilters = {}, now = new Date()) {
  const q = clean(f.q);
  const phase: SQL | undefined =
    f.phase === "waiting"
      ? eq(emsWorkRequests.status, "open")
      : f.phase === "overdue"
        ? and(eq(emsWorkRequests.status, "open"), lte(emsWorkRequests.dueAt, now))
        : f.phase
          ? eq(emsWorkRequests.status, f.phase)
          : undefined;
  return db
    .select()
    .from(emsWorkRequests)
    .where(
      and(
        f.subjectId ? eq(emsWorkRequests.subjectId, f.subjectId) : undefined,
        f.initiatorId ? eq(emsWorkRequests.initiatorId, f.initiatorId) : undefined,
        phase,
        q
          ? or(
              like(emsWorkRequests.subjectName, `%${q}%`),
              like(emsWorkRequests.initiatorName, `%${q}%`),
              eq(emsWorkRequests.staticId, q),
            )
          : undefined,
      ),
    )
    .orderBy(desc(emsWorkRequests.id))
    .limit(f.limit ?? 100);
}

/** Счётчики Д6: отчёты на проверке по видам, запросы без ответа и просроченные. organizerId — только свои. */
export async function workDashboard(db: Db, organizerId?: string, now = new Date()) {
  const reports = async (kind: string) =>
    Number(
      (
        await db
          .select({ n: count() })
          .from(emsWorkReports)
          .where(
            and(
              eq(emsWorkReports.kind, kind),
              eq(emsWorkReports.status, "pending"),
              organizerId ? eq(emsWorkReports.organizerId, organizerId) : undefined,
            ),
          )
      )[0]?.n ?? 0,
    );
  const requests = async (overdue: boolean) =>
    Number(
      (
        await db
          .select({ n: count() })
          .from(emsWorkRequests)
          .where(
            and(
              eq(emsWorkRequests.status, "open"),
              overdue ? lte(emsWorkRequests.dueAt, now) : undefined,
              organizerId ? eq(emsWorkRequests.initiatorId, organizerId) : undefined,
            ),
          )
      )[0]?.n ?? 0,
    );
  const [briefing, answers, waiting, overdue] = await Promise.all([
    reports("briefing"),
    reports("request"),
    requests(false),
    requests(true),
  ]);
  return { briefing, answers, waiting, overdue };
}

// ---------------- Просрочка ----------------

/**
 * Пометить запросы без ответа в срок (Q18): уведомление инициатору (создать ли взыскание — решает он)
 * и сотруднику. Один раз на запрос. Вызывает бот EMS по расписанию.
 */
export async function flagOverdueWorkRequests(db: Db, now = new Date()): Promise<number> {
  const due = await db
    .select()
    .from(emsWorkRequests)
    .where(
      and(
        eq(emsWorkRequests.status, "open"),
        lte(emsWorkRequests.dueAt, now),
        isNull(emsWorkRequests.overdueAt),
      ),
    )
    .limit(100);
  let flagged = 0;
  for (const r of due) {
    const ok = await db.transaction(async (tx) => {
      const [res] = await tx
        .update(emsWorkRequests)
        .set({ overdueAt: now, updatedAt: now })
        .where(
          and(
            eq(emsWorkRequests.id, r.id),
            eq(emsWorkRequests.status, "open"),
            isNull(emsWorkRequests.overdueAt),
          ),
        );
      if (!res.affectedRows) return false;
      await notify(
        tx,
        {
          recipients: [r.initiatorId],
          category: "discipline",
          tone: "bad",
          title: `Нет ответа на запрос работы — ${r.subjectName}`,
          body: "Срок ответа истёк. Решите, создавать ли взыскание.",
          link: REQUESTS_LINK,
          dedupeKey: `work-request:${r.id}:overdue`,
        },
        now,
      );
      await notify(
        tx,
        {
          recipients: [r.subjectId],
          category: "discipline",
          tone: "bad",
          title: "Истёк срок ответа на запрос работы",
          body: "Ответить ещё можно — отчёт будет помечен «Поздно».",
          link: MY_LINK,
          dedupeKey: `work-request:${r.id}:overdue`,
        },
        now,
      );
      return true;
    });
    if (ok) flagged++;
  }
  return flagged;
}
