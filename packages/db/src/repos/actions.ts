/**
 * §9.6 Журнал служебных действий (`ems_actions`). Пишется в той же транзакции, что и само действие;
 * одно действие — один объект: повтор ничего не добавляет (INSERT IGNORE по уникальному ключу).
 */
import { and, count, desc, eq, gte, isNull, lt, ne, or } from "drizzle-orm";
import type { Db } from "../client";
import { emsActions, emsSubmissionEvents } from "../schema";

export type EmsActionRow = typeof emsActions.$inferSelect;

export interface NewEmsAction {
  actorId: string;
  kind: string;
  objectKey: string;
  result: string;
  subjectId?: string | null;
  department?: string;
  summary: string;
  link?: string | null;
}

/** Записать действие; такое же (тот же человек, вид и объект) уже есть — false. */
export async function recordEmsAction(db: Db, a: NewEmsAction, now = new Date()): Promise<boolean> {
  const [res] = await db
    .insert(emsActions)
    .ignore()
    .values({
      actorId: a.actorId,
      kind: a.kind.slice(0, 32),
      objectKey: a.objectKey.slice(0, 64),
      result: a.result.slice(0, 16),
      subjectId: a.subjectId ?? null,
      department: (a.department ?? "").slice(0, 8),
      summary: a.summary.slice(0, 300),
      link: a.link?.slice(0, 300) ?? null,
      at: now,
    });
  return res.affectedRows > 0;
}

/**
 * Отменить действия по объекту (решение изменил старший): запись остаётся с пометкой и причиной.
 * keep — действие, которое не трогать (собственное изменение решения того же человека).
 */
export async function cancelEmsActions(
  db: Db,
  input: { objectKey: string; by: string; reason: string; keep?: { actorId: string; kind: string } },
  now = new Date(),
): Promise<number> {
  const [res] = await db
    .update(emsActions)
    .set({ cancelledAt: now, cancelledBy: input.by, cancelReason: input.reason.slice(0, 1000) })
    .where(
      and(
        eq(emsActions.objectKey, input.objectKey),
        isNull(emsActions.cancelledAt),
        input.keep
          ? or(ne(emsActions.actorId, input.keep.actorId), ne(emsActions.kind, input.keep.kind))
          : undefined,
      ),
    );
  return res.affectedRows;
}

/** Круг рассмотрения заявки: сколько раз автор вернул её после доработки. */
export async function submissionRound(db: Db, submissionId: number): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(emsSubmissionEvents)
    .where(
      and(eq(emsSubmissionEvents.submissionId, submissionId), eq(emsSubmissionEvents.action, "resubmit")),
    );
  return Number(row?.n ?? 0);
}

/** Действия человека за период [from, to): свежие сверху. */
export async function listEmsActions(
  db: Db,
  actorId: string,
  period: { from: Date; to: Date },
  limit = 500,
): Promise<EmsActionRow[]> {
  return db
    .select()
    .from(emsActions)
    .where(
      and(eq(emsActions.actorId, actorId), gte(emsActions.at, period.from), lt(emsActions.at, period.to)),
    )
    .orderBy(desc(emsActions.at), desc(emsActions.id))
    .limit(limit);
}

/** Сколько засчитанных служебных действий у человека с даты (№121: с прошлого повышения). */
export async function countEmsActionsSince(db: Db, actorId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(emsActions)
    .where(and(eq(emsActions.actorId, actorId), gte(emsActions.at, since), isNull(emsActions.cancelledAt)));
  return Number(row?.n ?? 0);
}
