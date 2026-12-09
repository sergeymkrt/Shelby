/**
 * Квалификации (Д10; этап 10, часть 3): выдача и отзыв «Терапевта». Одна действующая у человека —
 * уникальный (qualification, active_user_id). Права и журнал — на сайте; сотруднику — уведомление.
 */
import { type Qualification, QUALIFICATION_TITLE } from "@shelby/core/site";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../client";
import { emsQualifications } from "../schema";
import { notify } from "./site";

export type EmsQualificationRow = typeof emsQualifications.$inferSelect;
export const THERAPIST_LINK = "/ems/work/therapist";

export const getEmsQualification = async (db: Db, id: number): Promise<EmsQualificationRow | null> =>
  (await db.select().from(emsQualifications).where(eq(emsQualifications.id, id)))[0] ?? null;

/** Действующие (active) или весь журнал выдачи и отзыва, новые сверху. */
export async function listEmsQualifications(
  db: Db,
  q: Qualification,
  opts: { active?: boolean; limit?: number } = {},
): Promise<EmsQualificationRow[]> {
  return db
    .select()
    .from(emsQualifications)
    .where(
      and(
        eq(emsQualifications.qualification, q),
        opts.active ? isNotNull(emsQualifications.activeUserId) : undefined,
      ),
    )
    .orderBy(desc(emsQualifications.grantedAt), desc(emsQualifications.id))
    .limit(Math.min(opts.limit ?? 500, 1000));
}

/** Выдать; уже действует — «active». */
export async function grantEmsQualification(
  db: Db,
  input: {
    qualification: Qualification;
    userId: string;
    userName: string;
    link: string;
    comment: string;
    actorId: string;
  },
  now = new Date(),
): Promise<EmsQualificationRow | "active"> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsQualifications)
      .ignore()
      .values({
        qualification: input.qualification,
        userId: input.userId,
        userName: input.userName.slice(0, 100),
        activeUserId: input.userId,
        link: input.link.slice(0, 300),
        comment: input.comment.slice(0, 500),
        grantedBy: input.actorId,
        grantedAt: now,
      });
    if (!res.affectedRows) return "active";
    await notify(
      tx,
      {
        recipients: [input.userId],
        category: "promotions",
        group: "mine_staff",
        tone: "good",
        title: `Вам выдана квалификация «${QUALIFICATION_TITLE[input.qualification]}»`,
        body: input.comment || "Роль квалификации в Discord выдаст руководство.",
        link: THERAPIST_LINK,
      },
      now,
    );
    return (await getEmsQualification(tx, res.insertId))!;
  });
}

/** Отозвать действующую; уже отозвана — «missing». */
export async function revokeEmsQualification(
  db: Db,
  input: { id: number; actorId: string; reason: string },
  now = new Date(),
): Promise<EmsQualificationRow | "missing"> {
  return db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(emsQualifications)
      .where(eq(emsQualifications.id, input.id))
      .for("update");
    if (!q?.activeUserId) return "missing";
    await tx
      .update(emsQualifications)
      .set({
        activeUserId: null,
        revokedBy: input.actorId,
        revokedAt: now,
        revokeReason: input.reason.slice(0, 500),
      })
      .where(eq(emsQualifications.id, q.id));
    await notify(
      tx,
      {
        recipients: [q.userId],
        category: "promotions",
        group: "mine_staff",
        tone: "bad",
        title: `Квалификация «${QUALIFICATION_TITLE[q.qualification as Qualification] ?? q.qualification}» отозвана`,
        body: input.reason,
        link: THERAPIST_LINK,
      },
      now,
    );
    return (await getEmsQualification(tx, q.id))!;
  });
}
