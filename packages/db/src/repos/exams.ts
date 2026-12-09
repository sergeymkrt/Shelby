/**
 * Экзамены и лекции (Г1–Г4, этап 10). Переходы — под блокировкой строки (SELECT … FOR UPDATE):
 * запись → взять в работу → назначить (время и голосовой канал) → результат; отмена — до результата.
 * Результат — служебное действие экзаменатора (ems_actions). Напоминание за 15 минут отправляет бот EMS
 * (remindEmsExams).
 */
import {
  decisionTone,
  EXAM_REMIND_MINUTES,
  type ExamRules,
  examActionKey,
  examStatusTitle,
  isExamOpen,
  signupBlock,
} from "@shelby/core/site";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  like,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../client";
import { emsExams } from "../schema";
import { recordEmsAction } from "./actions";
import { notify } from "./site";

export type EmsExamRow = typeof emsExams.$inferSelect;

export const examLink = (id: number) => `/ems/exams/${id}`;
const what = (e: { kind: string; examTitle: string }) =>
  `${e.kind === "lecture" ? "Лекция" : "Экзамен"} «${e.examTitle}»`;

export const getEmsExam = async (db: Db, id: number): Promise<EmsExamRow | null> =>
  (await db.select().from(emsExams).where(eq(emsExams.id, id)))[0] ?? null;

export interface ExamSubject {
  subjectId: string;
  subjectName: string;
  staticId: string | null;
  subjectDepartment: string;
  rank: number | null;
}

/** Прежние записи сотрудника: для предела попыток и повторной записи. */
export async function listEmsExamHistory(db: Db, subjectId: string) {
  return db
    .select({ kind: emsExams.kind, examKey: emsExams.examKey, status: emsExams.status })
    .from(emsExams)
    .where(eq(emsExams.subjectId, subjectId));
}

/**
 * Записаться. Повтор проверяется под блокировкой записей сотрудника: две вкладки не создадут две
 * записи. Возвращает строку — почему нельзя.
 */
export async function createEmsExam(
  db: Db,
  input: ExamSubject & {
    kind: string;
    department: string;
    examKey: string;
    examTitle: string;
    note: string;
    rules: ExamRules;
  },
  now = new Date(),
): Promise<EmsExamRow | string> {
  return db.transaction(async (tx) => {
    const history = await tx
      .select({ kind: emsExams.kind, examKey: emsExams.examKey, status: emsExams.status })
      .from(emsExams)
      .where(eq(emsExams.subjectId, input.subjectId))
      .for("update");
    const block = signupBlock(
      input.kind === "lecture" ? "lecture" : "exam",
      input.examKey,
      input.rules,
      history,
    );
    if (block) return block;
    const [res] = await tx.insert(emsExams).values({
      kind: input.kind,
      department: input.department,
      examKey: input.examKey,
      examTitle: input.examTitle.slice(0, 100),
      subjectId: input.subjectId,
      subjectName: input.subjectName.slice(0, 100),
      staticId: input.staticId,
      subjectDepartment: input.subjectDepartment,
      rank: input.rank,
      note: input.note.slice(0, 500),
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });
    return (await getEmsExam(tx, res.insertId))!;
  });
}

/**
 * Взять в работу или снять с себя. Чужой экзамен снимает только старший (force). При снятии назначение
 * сбрасывается: сотруднику — уведомление, что время отменено.
 */
export async function takeEmsExam(
  db: Db,
  input: { id: number; actorId: string; actorName: string; release: boolean; force?: boolean },
  now = new Date(),
): Promise<EmsExamRow | "status" | "taken"> {
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(emsExams).where(eq(emsExams.id, input.id)).for("update");
    if (!e || !isExamOpen(e.status)) return "status";
    if (input.release) {
      if (!e.examinerId) return "status";
      if (e.examinerId !== input.actorId && !input.force) return "taken";
      await tx
        .update(emsExams)
        .set({
          status: "pending",
          examinerId: null,
          examinerName: null,
          takenAt: null,
          scheduledAt: null,
          channelId: null,
          channelName: null,
          remindedAt: null,
          updatedAt: now,
        })
        .where(eq(emsExams.id, e.id));
      if (e.status === "scheduled")
        await notify(
          tx,
          {
            recipients: [e.subjectId],
            category: "applications",
            group: "mine_forms",
            title: `${what(e)}: время отменено`,
            body: "Экзаменатор снят с записи. Новое время назначит другой экзаменатор.",
            link: examLink(e.id),
          },
          now,
        );
    } else {
      if (e.examinerId && e.examinerId !== input.actorId) return "taken";
      if (e.examinerId === input.actorId) return e;
      await tx
        .update(emsExams)
        .set({
          examinerId: input.actorId,
          examinerName: input.actorName.slice(0, 100),
          takenAt: now,
          updatedAt: now,
        })
        .where(eq(emsExams.id, e.id));
    }
    return (await getEmsExam(tx, e.id))!;
  });
}

/**
 * Назначить время и голосовой канал (или перенести). Назначает закреплённый экзаменатор; свободную
 * запись назначивший берёт на себя. Сотруднику — обязательное уведомление.
 */
export async function scheduleEmsExam(
  db: Db,
  input: {
    id: number;
    actorId: string;
    actorName: string;
    scheduledAt: Date;
    channelId: string;
    channelName: string;
    /** Время и канал для текста уведомления: «12.12.2026 18:00 МСК», «🔊 Экзамены». */
    whenText: string;
    whereText: string;
  },
  now = new Date(),
): Promise<EmsExamRow | "status" | "taken"> {
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(emsExams).where(eq(emsExams.id, input.id)).for("update");
    if (!e || !isExamOpen(e.status)) return "status";
    if (e.examinerId && e.examinerId !== input.actorId) return "taken";
    const moved = e.status === "scheduled";
    await tx
      .update(emsExams)
      .set({
        status: "scheduled",
        examinerId: input.actorId,
        examinerName: input.actorName.slice(0, 100),
        takenAt: e.takenAt ?? now,
        scheduledAt: input.scheduledAt,
        channelId: input.channelId,
        channelName: input.channelName.slice(0, 100),
        remindedAt: null,
        updatedAt: now,
      })
      .where(eq(emsExams.id, e.id));
    await notify(
      tx,
      {
        recipients: [e.subjectId],
        category: "applications",
        group: "mine_forms",
        title: `${what(e)}: ${moved ? "время перенесено" : "назначено время"}`,
        body: `${input.whenText}, ${input.whereText}. Проводит ${input.actorName}.`,
        link: examLink(e.id),
      },
      now,
    );
    return (await getEmsExam(tx, e.id))!;
  });
}

/** Результат: сдан / не сдан. Ставит закреплённый экзаменатор; свободную запись — берёт на себя. */
export async function resultEmsExam(
  db: Db,
  input: {
    id: number;
    actorId: string;
    actorName: string;
    passed: boolean;
    comment: string;
    evidence: string;
  },
  now = new Date(),
): Promise<EmsExamRow | "status" | "taken"> {
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(emsExams).where(eq(emsExams.id, input.id)).for("update");
    if (!e || !isExamOpen(e.status)) return "status";
    if (e.examinerId && e.examinerId !== input.actorId) return "taken";
    const status = input.passed ? "passed" : "failed";
    await tx
      .update(emsExams)
      .set({
        status,
        examinerId: input.actorId,
        examinerName: input.actorName.slice(0, 100),
        takenAt: e.takenAt ?? now,
        resultAt: now,
        resultComment: input.comment.slice(0, 1000) || null,
        evidence: input.evidence,
        updatedAt: now,
      })
      .where(eq(emsExams.id, e.id));
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "exam_result",
        objectKey: examActionKey(e.id),
        result: status,
        subjectId: e.subjectId,
        department: e.department,
        summary: `${what(e)} — ${e.subjectName}: ${examStatusTitle(e.kind, status).toLowerCase()}`,
        link: examLink(e.id),
      },
      now,
    );
    await notify(
      tx,
      {
        recipients: [e.subjectId],
        category: "applications",
        group: "mine_forms",
        tone: decisionTone(input.passed),
        title: `${what(e)}: ${examStatusTitle(e.kind, status).toLowerCase()}`,
        body: input.comment || (input.passed ? "Поздравляем!" : "Результат на сайте."),
        link: examLink(e.id),
      },
      now,
    );
    return (await getEmsExam(tx, e.id))!;
  });
}

/** Отменить до результата: сам сотрудник или экзаменатор. Другой стороне — уведомление. */
export async function cancelEmsExam(
  db: Db,
  input: { id: number; actorId: string; comment: string | null },
  now = new Date(),
): Promise<EmsExamRow | "status"> {
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(emsExams).where(eq(emsExams.id, input.id)).for("update");
    if (!e || !isExamOpen(e.status)) return "status";
    await tx
      .update(emsExams)
      .set({
        status: "cancelled",
        cancelledBy: input.actorId,
        resultComment: input.comment?.slice(0, 1000) ?? null,
        resultAt: now,
        updatedAt: now,
      })
      .where(eq(emsExams.id, e.id));
    const others = [e.subjectId, e.examinerId].filter((x): x is string => !!x && x !== input.actorId);
    await notify(
      tx,
      {
        recipients: others,
        category: "applications",
        group: "rv_exams",
        title: `${what(e)} ${e.kind === "lecture" ? "отменена" : "отменён"} — ${e.subjectName}`,
        body: input.comment || "Запись отменена.",
        link: examLink(e.id),
      },
      now,
    );
    return (await getEmsExam(tx, e.id))!;
  });
}

export interface ExamFilters {
  /** Отделы экзаменов; undefined — все, пусто — ничего. */
  departments?: readonly string[];
  kind?: string;
  /** free (ждут экзаменатора) | taken (взяты, не назначены) | scheduled | open | done (сдан/не сдан) | cancelled | archive. */
  tab?: string;
  subjectId?: string;
  examinerId?: string;
  q?: string;
  limit?: number;
}

const clean = (q: string | undefined) => q?.trim().replace(/[%_\\]/g, "") ?? "";

function tabWhere(tab: string | undefined): SQL | undefined {
  switch (tab) {
    case "free":
      return and(eq(emsExams.status, "pending"), isNull(emsExams.examinerId));
    case "taken":
      return and(eq(emsExams.status, "pending"), isNotNull(emsExams.examinerId));
    case "scheduled":
      return eq(emsExams.status, "scheduled");
    case "open":
      return inArray(emsExams.status, ["pending", "scheduled"]);
    case "done":
      return inArray(emsExams.status, ["passed", "failed"]);
    case "cancelled":
      return eq(emsExams.status, "cancelled");
    case "archive":
      return inArray(emsExams.status, ["passed", "failed", "cancelled"]);
    default:
      return undefined;
  }
}

export async function listEmsExams(db: Db, f: ExamFilters = {}) {
  const q = clean(f.q);
  const scheduled = f.tab === "scheduled";
  return db
    .select()
    .from(emsExams)
    .where(
      and(
        f.departments
          ? f.departments.length
            ? inArray(emsExams.department, [...f.departments])
            : sql`false`
          : undefined,
        f.kind ? eq(emsExams.kind, f.kind) : undefined,
        tabWhere(f.tab),
        f.subjectId ? eq(emsExams.subjectId, f.subjectId) : undefined,
        f.examinerId ? eq(emsExams.examinerId, f.examinerId) : undefined,
        q
          ? or(
              like(emsExams.subjectName, `%${q}%`),
              like(emsExams.examTitle, `%${q}%`),
              like(emsExams.examinerName, `%${q}%`),
              eq(emsExams.staticId, q),
            )
          : undefined,
      ),
    )
    .orderBy(scheduled ? emsExams.scheduledAt : desc(emsExams.id))
    .limit(f.limit ?? 100);
}

/** Счётчики сервиса: ждут экзаменатора, взяты мной без времени, назначены мне, назначены всего. */
export async function examDashboard(
  db: Db,
  departments: readonly string[],
  me: string,
  kind?: "exam" | "lecture",
) {
  if (!departments.length) return { free: 0, mine: 0, mineScheduled: 0, scheduled: 0 };
  const [row] = await db
    .select({
      free: sql<number>`sum(${emsExams.status} = 'pending' and ${emsExams.examinerId} is null)`,
      mine: sql<number>`sum(${emsExams.status} = 'pending' and ${emsExams.examinerId} = ${me})`,
      mineScheduled: sql<number>`sum(${emsExams.status} = 'scheduled' and ${emsExams.examinerId} = ${me})`,
      scheduled: sql<number>`sum(${emsExams.status} = 'scheduled')`,
    })
    .from(emsExams)
    .where(
      and(
        inArray(emsExams.department, [...departments]),
        inArray(emsExams.status, ["pending", "scheduled"]),
        kind ? eq(emsExams.kind, kind) : undefined,
      ),
    );
  return {
    free: Number(row?.free ?? 0),
    mine: Number(row?.mine ?? 0),
    mineScheduled: Number(row?.mineScheduled ?? 0),
    scheduled: Number(row?.scheduled ?? 0),
  };
}

/** Сколько открытых записей у сотрудника (для бейджа «Мои экзамены»). */
export async function countOpenEmsExams(db: Db, subjectId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(emsExams)
    .where(and(eq(emsExams.subjectId, subjectId), inArray(emsExams.status, ["pending", "scheduled"])));
  return row?.n ?? 0;
}

/**
 * Напоминание за 15 минут (бот EMS, раз в минуту): сотруднику и экзаменатору, один раз на назначение
 * (перенос сбрасывает отметку). Отключаемое — «Напоминания календаря».
 */
export async function remindEmsExams(db: Db, now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + EXAM_REMIND_MINUTES * 60_000);
  const due = await db
    .select()
    .from(emsExams)
    .where(
      and(
        eq(emsExams.status, "scheduled"),
        isNull(emsExams.remindedAt),
        gt(emsExams.scheduledAt, now),
        lte(emsExams.scheduledAt, soon),
      ),
    );
  let sent = 0;
  for (const e of due) {
    await db.transaction(async (tx) => {
      const [lock] = await tx.select().from(emsExams).where(eq(emsExams.id, e.id)).for("update");
      if (!lock || lock.status !== "scheduled" || lock.remindedAt || !lock.scheduledAt) return;
      if (lock.scheduledAt.getTime() !== e.scheduledAt?.getTime()) return;
      await tx.update(emsExams).set({ remindedAt: now }).where(eq(emsExams.id, e.id));
      const minutes = Math.max(1, Math.round((lock.scheduledAt.getTime() - now.getTime()) / 60_000));
      await notify(
        tx,
        {
          recipients: [lock.subjectId, lock.examinerId].filter((x): x is string => !!x),
          category: "calendar",
          group: "calendar",
          title: `${what(lock)} через ${minutes} мин`,
          body: `${lock.subjectName}${lock.channelName ? ` · 🔊 ${lock.channelName}` : ""}`,
          link: examLink(lock.id),
          dedupeKey: `exam:${lock.id}:remind:${lock.scheduledAt.getTime()}`,
        },
        now,
      );
      sent++;
    });
  }
  return sent;
}
