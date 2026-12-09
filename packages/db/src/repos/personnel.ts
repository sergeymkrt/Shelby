/**
 * Д5 «Кадровые действия» (этап 10, часть 4): очередь кадровых заявлений, исполнение одобренных переводов,
 * назначения и снятия со ссылкой на кадровый аудит, вакансии. Права — на сайте (`emsCan`, объект `staff`).
 */
import {
  EMS_POSITION_TITLE,
  EMS_RANK,
  type EmsPosition,
  rankActionKey,
  STAFF_EVENT_TITLE,
  type StaffEventKind,
  type SubmissionStatus,
} from "@shelby/core/site";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Db } from "../client";
import {
  emsActions,
  emsForms,
  emsRankHistory,
  emsRanks,
  emsStaffEvents,
  emsSubmissions,
  emsVacancies,
} from "../schema";
import { recordEmsAction } from "./actions";
import { notify } from "./site";

export type EmsStaffEventRow = typeof emsStaffEvents.$inferSelect;
export type EmsVacancyRow = typeof emsVacancies.$inferSelect;
export const PERSONNEL_LINK = "/ems/work/personnel";

export interface StaffSubmissionRow {
  s: typeof emsSubmissions.$inferSelect;
  form: { id: number; slug: string; title: string; staffKind: string };
}

/** Кадровые заявления в этих статусах (права — на сайте), свежие сверху. */
export async function listStaffSubmissions(
  db: Db,
  statuses: readonly SubmissionStatus[],
  limit = 300,
  kind?: string,
): Promise<StaffSubmissionRow[]> {
  const rows = await db
    .select({
      s: emsSubmissions,
      form: { id: emsForms.id, slug: emsForms.slug, title: emsForms.title, staffKind: emsForms.staffKind },
    })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(
      and(
        kind ? eq(emsForms.staffKind, kind) : isNotNull(emsForms.staffKind),
        inArray(emsSubmissions.status, [...statuses]),
      ),
    )
    .orderBy(desc(emsSubmissions.id))
    .limit(Math.min(limit, 1000));
  return rows.map((r) => ({ ...r, form: { ...r.form, staffKind: r.form.staffKind ?? "" } }));
}

/** Одобренные переводы и переводы из EMS, которые ещё не исполнены в Д5. */
export async function listUnexecutedStaff(db: Db, limit = 300): Promise<StaffSubmissionRow[]> {
  const rows = await db
    .select({
      s: emsSubmissions,
      form: { id: emsForms.id, slug: emsForms.slug, title: emsForms.title, staffKind: emsForms.staffKind },
    })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .leftJoin(emsStaffEvents, eq(emsStaffEvents.submissionId, emsSubmissions.id))
    .where(
      and(
        inArray(emsForms.staffKind, ["transfer", "transfer_out"]),
        eq(emsSubmissions.status, "approved"),
        isNull(emsStaffEvents.id),
      ),
    )
    .orderBy(emsSubmissions.decidedAt)
    .limit(Math.min(limit, 1000));
  return rows.map((r) => ({ ...r, form: { ...r.form, staffKind: r.form.staffKind ?? "" } }));
}

export const getStaffEventBySubmission = async (db: Db, submissionId: number) =>
  (await db.select().from(emsStaffEvents).where(eq(emsStaffEvents.submissionId, submissionId)))[0] ?? null;

/** Журнал исполненных кадровых действий; человек — только его. */
export async function listStaffEvents(
  db: Db,
  opts: { userId?: string; limit?: number } = {},
): Promise<EmsStaffEventRow[]> {
  return db
    .select()
    .from(emsStaffEvents)
    .where(opts.userId ? eq(emsStaffEvents.userId, opts.userId) : undefined)
    .orderBy(desc(emsStaffEvents.createdAt), desc(emsStaffEvents.id))
    .limit(Math.min(opts.limit ?? 200, 1000));
}

export interface NewStaffEvent {
  kind: StaffEventKind;
  userId: string;
  userName: string;
  departmentFrom: string;
  departmentTo: string;
  position: EmsPosition | null;
  /** Перевод — по одобренной заявке: одна запись на заявку. */
  submissionId: number | null;
  /** Пусто — действие прямо в карточке сотрудника (№91). */
  auditLink: string;
  note: string;
  actorId: string;
}

function eventText(e: NewStaffEvent): string {
  const pos = e.position ? `${EMS_POSITION_TITLE[e.position]} ${e.departmentTo}` : "";
  switch (e.kind) {
    case "transfer":
      return `${e.departmentFrom || "—"} → ${e.departmentTo || "—"}`;
    case "transfer_out":
      return "перевод из EMS";
    case "appoint":
      return `назначен(а): ${pos}`;
    case "remove":
      return `снят(а): ${pos}`;
  }
}

/**
 * Записать кадровое действие: служебное действие исполнившего и уведомление сотруднику — в одной
 * транзакции. Заявка уже исполнена — «done».
 */
export async function recordStaffEvent(
  db: Db,
  e: NewStaffEvent,
  now = new Date(),
): Promise<EmsStaffEventRow | "done"> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsStaffEvents)
      .ignore()
      .values({
        kind: e.kind,
        userId: e.userId,
        userName: e.userName.slice(0, 100),
        departmentFrom: e.departmentFrom.slice(0, 8),
        departmentTo: e.departmentTo.slice(0, 8),
        position: e.position,
        submissionId: e.submissionId,
        auditLink: e.auditLink.slice(0, 500),
        note: e.note.slice(0, 500),
        actorId: e.actorId,
        createdAt: now,
      });
    if (!res.affectedRows) return "done";
    const text = eventText(e);
    await recordEmsAction(
      tx,
      {
        actorId: e.actorId,
        kind: "staff_event",
        objectKey: `staff:${res.insertId}`,
        result: e.kind,
        subjectId: e.userId,
        department: e.departmentTo || e.departmentFrom,
        summary: `${STAFF_EVENT_TITLE[e.kind]}: ${e.userName} — ${text}`,
        link: e.auditLink || null,
      },
      now,
    );
    await notify(
      tx,
      {
        recipients: [e.userId],
        category: "promotions",
        group: "mine_staff",
        title: `${STAFF_EVENT_TITLE[e.kind]}: ${text}`,
        body: e.note,
        link: e.auditLink || null,
        dedupeKey: `staff:${res.insertId}`,
      },
      now,
    );
    return (await tx.select().from(emsStaffEvents).where(eq(emsStaffEvents.id, res.insertId)))[0]!;
  });
}

// ---------------- Перевод интерна в PM (№71) ----------------

export interface InternTransferRow {
  userId: string;
  /** Когда выдан 3 ранг и ссылка на кадровый аудит; null — в истории нет. */
  at: Date | null;
  auditUrl: string | null;
}

/**
 * Кого из интернов пора перевести в PM: выдан 3 ранг, перевода после этого не записали. `interns` — у кого
 * сейчас роль IN. `moved` — кому роль PM уже дали: такой остаётся в списке, если до 3 ранга его повысили
 * интерном не раньше `since`, — чтобы успеть записать ссылку на кадровый аудит.
 */
export async function listInternTransfers(
  db: Db,
  opts: { interns: readonly string[]; moved: readonly string[]; since: Date },
): Promise<InternTransferRow[]> {
  const ids = [...new Set([...opts.interns, ...opts.moved])];
  if (!ids.length) return [];
  const [ranked, history, done] = await Promise.all([
    db
      .select({ id: emsRanks.discordId })
      .from(emsRanks)
      .where(and(inArray(emsRanks.discordId, ids), gte(emsRanks.rank, EMS_RANK.internMax))),
    db
      .select()
      .from(emsRankHistory)
      .where(
        and(
          inArray(emsRankHistory.discordId, ids),
          gte(emsRankHistory.rankTo, EMS_RANK.internMax),
          or(isNull(emsRankHistory.rankFrom), lt(emsRankHistory.rankFrom, EMS_RANK.internMax)),
        ),
      )
      .orderBy(asc(emsRankHistory.id)),
    db
      .select({ userId: emsStaffEvents.userId, at: emsStaffEvents.createdAt })
      .from(emsStaffEvents)
      .where(
        and(inArray(emsStaffEvents.userId, ids), inArray(emsStaffEvents.kind, ["transfer", "transfer_out"])),
      ),
  ]);
  const last = new Map(history.map((h) => [h.discordId, h]));
  const interns = new Set(opts.interns);
  // Отдел на момент повышения помнит журнал служебных действий.
  const keys = [...last.values()].filter((h) => !interns.has(h.discordId)).map((h) => rankActionKey(h.id));
  const asIntern = new Set(
    keys.length
      ? (
          await db
            .select({ key: emsActions.objectKey })
            .from(emsActions)
            .where(and(inArray(emsActions.objectKey, keys), eq(emsActions.department, "IN")))
        ).map((x) => x.key)
      : [],
  );
  return ranked.flatMap(({ id }) => {
    const h = last.get(id);
    if (!interns.has(id) && !(h && h.at >= opts.since && asIntern.has(rankActionKey(h.id)))) return [];
    if (done.some((d) => d.userId === id && (!h || d.at >= h.at))) return [];
    return [{ userId: id, at: h?.at ?? null, auditUrl: h?.auditUrl ?? null }];
  });
}

/** Записать перевод интерна в PM; уже записан — «done». Блокировка строки ранга: двойного нажатия нет. */
export async function recordInternTransfer(
  db: Db,
  e: { userId: string; userName: string; auditLink: string; note: string; actorId: string },
  opts: Parameters<typeof listInternTransfers>[1],
  now = new Date(),
): Promise<EmsStaffEventRow | "done"> {
  return db.transaction(
    async (tx) => {
      await tx
        .select({ id: emsRanks.discordId })
        .from(emsRanks)
        .where(eq(emsRanks.discordId, e.userId))
        .for("update");
      if (!(await listInternTransfers(tx, opts)).some((x) => x.userId === e.userId)) return "done" as const;
      return recordStaffEvent(
        tx,
        {
          ...e,
          kind: "transfer",
          departmentFrom: "IN",
          departmentTo: "PM",
          position: null,
          submissionId: null,
        },
        now,
      );
    },
    // Ждавший блокировку должен увидеть запись первого.
    { isolationLevel: "read committed" },
  );
}

// ---------------- Вакансии ----------------

export async function listEmsVacancies(
  db: Db,
  opts: { open?: boolean; limit?: number } = {},
): Promise<EmsVacancyRow[]> {
  return db
    .select()
    .from(emsVacancies)
    .where(opts.open ? isNull(emsVacancies.closedAt) : undefined)
    .orderBy(desc(emsVacancies.createdAt), desc(emsVacancies.id))
    .limit(Math.min(opts.limit ?? 200, 1000));
}

export const getEmsVacancy = async (db: Db, id: number): Promise<EmsVacancyRow | null> =>
  (await db.select().from(emsVacancies).where(eq(emsVacancies.id, id)))[0] ?? null;

export async function createEmsVacancy(
  db: Db,
  v: { department: string; title: string; description: string; actorId: string },
  now = new Date(),
): Promise<EmsVacancyRow> {
  const [res] = await db.insert(emsVacancies).values({
    department: v.department.slice(0, 8),
    title: v.title.slice(0, 100),
    description: v.description,
    createdBy: v.actorId,
    createdAt: now,
  });
  return (await getEmsVacancy(db, res.insertId))!;
}

/** Закрыть открытую; уже закрыта — «missing». */
export async function closeEmsVacancy(
  db: Db,
  id: number,
  actorId: string,
  now = new Date(),
): Promise<EmsVacancyRow | "missing"> {
  const [res] = await db
    .update(emsVacancies)
    .set({ closedAt: now, closedBy: actorId })
    .where(and(eq(emsVacancies.id, id), isNull(emsVacancies.closedAt)));
  if (!res.affectedRows) return "missing";
  return (await getEmsVacancy(db, id))!;
}
