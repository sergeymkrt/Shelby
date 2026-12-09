/**
 * Контроль работы (Д6, Г5в): брифинги, запросы «проделанной работы» и ответы на них.
 * Переходы — под блокировкой строки (SELECT … FOR UPDATE). Решения и запросы — в журнал служебных
 * действий (ems_actions). Просрочку ответа помечает бот EMS (flagOverdueWorkRequests); взыскание
 * само не выдаётся — инициатор получает уведомление и решает сам.
 */
import {
  briefingActionKey,
  decisionTone,
  isTakeStale,
  workActionKey,
  workRequestActionKey,
} from "@shelby/core/site";
import { and, count, desc, eq, inArray, isNotNull, isNull, like, lte, or, type SQL, sql } from "drizzle-orm";
import type { Db } from "../client";
import { emsBriefings, emsWorkReports, emsWorkRequests } from "../schema";
import { recordEmsAction } from "./actions";
import { notify, settleNotifications } from "./site";

export type EmsWorkReportRow = typeof emsWorkReports.$inferSelect;
export type EmsBriefingRow = typeof emsBriefings.$inferSelect;
export type EmsWorkRequestRow = typeof emsWorkRequests.$inferSelect;

const reportLink = (id: number) => `/ems/work/control/${id}`;
const REQUESTS_LINK = "/ems/work/control?kind=request&tab=requests";
const BRIEFINGS_LINK = "/ems/work/control?kind=briefing";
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

export const getEmsBriefing = async (db: Db, id: number): Promise<EmsBriefingRow | null> =>
  (await db.select().from(emsBriefings).where(eq(emsBriefings.id, id)))[0] ?? null;

/** Последние брифинги, у каждого — запросы отчётов. organizerId — только свои. */
export async function listEmsBriefings(db: Db, f: { organizerId?: string; limit?: number } = {}) {
  const rows = await db
    .select()
    .from(emsBriefings)
    .where(f.organizerId ? eq(emsBriefings.organizerId, f.organizerId) : undefined)
    .orderBy(desc(emsBriefings.id))
    .limit(f.limit ?? 50);
  const ids = rows.map((r) => r.id);
  const requests = ids.length
    ? await db.select().from(emsWorkRequests).where(inArray(emsWorkRequests.briefingId, ids))
    : [];
  return rows.map((r) => ({ ...r, requests: requests.filter((x) => x.briefingId === r.id) }));
}

export interface BriefingInput {
  title: string;
  heldAt: Date;
  organizerId: string;
  organizerName: string;
  participants: { id: string; name: string; staticId: string | null; department: string }[];
  note: string;
  report: {
    reporters: readonly string[];
    periodFrom: Date;
    periodTo: Date;
    dueAt: Date;
    periodText: string;
    dueText: string;
  } | null;
  heldText: string;
}

const briefingNote = (b: BriefingInput) => `Брифинг «${b.title}». ${b.note}`.trim().slice(0, 1000);

/** Запрос отчёта участнику брифинга. */
const requestOf = (
  briefingId: number,
  b: BriefingInput,
  report: NonNullable<BriefingInput["report"]>,
  p: BriefingInput["participants"][number],
  now: Date,
) => ({
  briefingId,
  subjectId: p.id,
  subjectName: p.name.slice(0, 100),
  staticId: p.staticId,
  department: p.department,
  initiatorId: b.organizerId,
  initiatorName: b.organizerName.slice(0, 100),
  periodFrom: report.periodFrom,
  periodTo: report.periodTo,
  note: briefingNote(b),
  dueAt: report.dueAt,
  status: "open",
  createdAt: now,
  updatedAt: now,
});

/** Создать брифинг: участникам — уведомление; с кого отчёт — запрос с периодом и сроком брифинга. */
export async function createEmsBriefing(
  db: Db,
  input: BriefingInput,
  now = new Date(),
): Promise<EmsBriefingRow> {
  return db.transaction(async (tx) => {
    const { report } = input;
    const organizerName = input.organizerName.slice(0, 100);
    const [res] = await tx.insert(emsBriefings).values({
      title: input.title,
      heldAt: input.heldAt,
      organizerId: input.organizerId,
      organizerName,
      participants: JSON.stringify(input.participants.map((p) => ({ id: p.id, name: p.name }))),
      note: input.note,
      periodFrom: report?.periodFrom ?? null,
      periodTo: report?.periodTo ?? null,
      dueAt: report?.dueAt ?? null,
      createdAt: now,
    });
    const id = Number(res.insertId);
    const reporters = input.participants.filter((p) => report?.reporters.includes(p.id));
    if (report && reporters.length)
      await tx.insert(emsWorkRequests).values(reporters.map((p) => requestOf(id, input, report, p, now)));
    await recordEmsAction(
      tx,
      {
        actorId: input.organizerId,
        kind: "briefing",
        objectKey: briefingActionKey(id),
        result: "created",
        subjectId: null,
        department: "HAD",
        summary: `Брифинг №${id} — ${input.title}`.slice(0, 200),
        link: BRIEFINGS_LINK,
      },
      now,
    );
    for (const p of input.participants) {
      const ask =
        report && report.reporters.includes(p.id)
          ? ` Отчёт за период ${report.periodText} сдайте до ${report.dueText}.`
          : "";
      await notify(
        tx,
        {
          recipients: [p.id],
          category: "discipline",
          group: "mine_work",
          title: `Брифинг: ${input.title}`.slice(0, 200),
          body: `Время: ${input.heldText}, организатор — ${organizerName}.${ask}${input.note ? ` ${input.note}` : ""}`,
          link: MY_LINK,
          dedupeKey: `briefing:${id}:new`,
        },
        now,
      );
    }
    return (await getEmsBriefing(tx, id))!;
  });
}

/**
 * Изменить брифинг (№100): тему, время, организатора, участников и отчёт. Запросы без ответа обновляются; у тех,
 * с кого отчёт больше не нужен, — отменяются; сданные отчёты остаются. Участникам — уведомление.
 */
export async function updateEmsBriefing(
  db: Db,
  input: BriefingInput & { id: number; actorId: string },
  now = new Date(),
): Promise<EmsBriefingRow | "status"> {
  return db.transaction(async (tx) => {
    const { report } = input;
    const [b] = await tx.select().from(emsBriefings).where(eq(emsBriefings.id, input.id)).for("update");
    if (!b || b.cancelledAt) return "status";
    const requests = await tx
      .select()
      .from(emsWorkRequests)
      .where(and(eq(emsWorkRequests.briefingId, b.id), inArray(emsWorkRequests.status, ["open", "answered"])))
      .for("update");
    const organizerName = input.organizerName.slice(0, 100);
    await tx
      .update(emsBriefings)
      .set({
        title: input.title,
        heldAt: input.heldAt,
        organizerId: input.organizerId,
        organizerName,
        participants: JSON.stringify(input.participants.map((p) => ({ id: p.id, name: p.name }))),
        note: input.note,
        periodFrom: report?.periodFrom ?? null,
        periodTo: report?.periodTo ?? null,
        dueAt: report?.dueAt ?? null,
      })
      .where(eq(emsBriefings.id, b.id));

    const wanted = new Set(report?.reporters ?? []);
    const open = requests.filter((r) => r.status === "open");
    const drop = open.filter((r) => !wanted.has(r.subjectId)).map((r) => r.id);
    const keep = open.filter((r) => wanted.has(r.subjectId)).map((r) => r.id);
    if (drop.length)
      await tx
        .update(emsWorkRequests)
        .set({ status: "cancelled", cancelledBy: input.actorId, updatedAt: now })
        .where(inArray(emsWorkRequests.id, drop));
    if (report && keep.length) {
      // Новый срок — просрочку считаем заново; прежний — второй раз о ней не сообщаем.
      const moved = b.dueAt?.getTime() !== report.dueAt.getTime();
      await tx
        .update(emsWorkRequests)
        .set({
          initiatorId: input.organizerId,
          initiatorName: organizerName,
          periodFrom: report.periodFrom,
          periodTo: report.periodTo,
          dueAt: report.dueAt,
          note: briefingNote(input),
          ...(moved ? { overdueAt: null } : {}),
          updatedAt: now,
        })
        .where(inArray(emsWorkRequests.id, keep));
    }
    const have = new Set(requests.map((r) => r.subjectId));
    const fresh = input.participants.filter((p) => wanted.has(p.id) && !have.has(p.id));
    if (report && fresh.length)
      await tx.insert(emsWorkRequests).values(fresh.map((p) => requestOf(b.id, input, report, p, now)));

    await settleNotifications(
      tx,
      { keys: [`briefing:${b.id}:new`, ...drop.map((id) => `work-request:${id}:overdue`)] },
      now,
    );
    const before = (JSON.parse(b.participants) as { id: string }[]).map((p) => p.id);
    const after = input.participants.map((p) => p.id);
    const key = `briefing:${b.id}:edit:${now.getTime()}`;
    for (const id of after) {
      const ask =
        report && wanted.has(id) ? ` Отчёт за период ${report.periodText} сдайте до ${report.dueText}.` : "";
      await notify(
        tx,
        {
          recipients: [id],
          category: "discipline",
          group: "mine_work",
          title: `${before.includes(id) ? "Брифинг изменён" : "Брифинг"}: ${input.title}`.slice(0, 200),
          body: `Время: ${input.heldText}, организатор — ${organizerName}.${ask}${input.note ? ` ${input.note}` : ""}`,
          link: MY_LINK,
          dedupeKey: key,
        },
        now,
      );
    }
    const removed = before.filter((id) => !after.includes(id));
    if (removed.length)
      await notify(
        tx,
        {
          recipients: removed,
          category: "discipline",
          group: "mine_work",
          title: `Вы больше не участник брифинга: ${input.title}`.slice(0, 200),
          body: "Если отчёт ещё не сдан, сдавать его не нужно.",
          link: MY_LINK,
          dedupeKey: key,
        },
        now,
      );
    return (await getEmsBriefing(tx, b.id))!;
  });
}

/** Отменить брифинг и его запросы без ответа; сданные отчёты остаются. */
export async function cancelEmsBriefing(
  db: Db,
  input: { id: number; actorId: string },
  now = new Date(),
): Promise<EmsBriefingRow | "status"> {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(emsBriefings).where(eq(emsBriefings.id, input.id)).for("update");
    if (!b || b.cancelledAt) return "status";
    const open = await tx
      .select()
      .from(emsWorkRequests)
      .where(and(eq(emsWorkRequests.briefingId, b.id), eq(emsWorkRequests.status, "open")))
      .for("update");
    await tx
      .update(emsBriefings)
      .set({ cancelledAt: now, cancelledBy: input.actorId })
      .where(eq(emsBriefings.id, b.id));
    const ids = open.map((r) => r.id);
    if (ids.length)
      await tx
        .update(emsWorkRequests)
        .set({ status: "cancelled", cancelledBy: input.actorId, updatedAt: now })
        .where(inArray(emsWorkRequests.id, ids));
    await settleNotifications(
      tx,
      { keys: [`briefing:${b.id}:new`, ...ids.map((id) => `work-request:${id}:overdue`)] },
      now,
    );
    await notify(
      tx,
      {
        recipients: (JSON.parse(b.participants) as { id: string }[]).map((p) => p.id),
        category: "discipline",
        group: "mine_work",
        title: `Брифинг отменён: ${b.title}`.slice(0, 200),
        body: "Если отчёт ещё не сдан, сдавать его не нужно.",
        link: MY_LINK,
        dedupeKey: `briefing:${b.id}:cancel`,
      },
      now,
    );
    return (await getEmsBriefing(tx, b.id))!;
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
        group: "mine_work",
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
        group: "mine_work",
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
      kind: r.briefingId === null ? "request" : "briefing",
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
        group: "rv_work",
        title: `${r.briefingId === null ? "Ответ на запрос работы" : "Отчёт после брифинга"} — ${input.authorName}`,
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
        group: "mine_work",
        tone: decisionTone(input.approve),
        title: `${KIND_TITLE[r.kind] ?? "Отчёт"} №${r.id}: ${input.approve ? "принят" : "отклонён"}`,
        body: input.comment ?? (input.approve ? "Отчёт принят." : "Отчёт отклонён."),
        link: MY_LINK,
        dedupeKey: `work:${r.id}:${status}`,
      },
      now,
    );
    if (!input.approve && r.requestId !== null && r.organizerId !== input.actorId)
      await notify(
        tx,
        {
          recipients: [r.organizerId],
          category: "discipline",
          group: "rv_work",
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
          group: "rv_work",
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
          group: "mine_work",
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
