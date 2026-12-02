/** Заявки на смену ника и фракции (database/changerequests.py старого бота). */
import { and, eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { changeRequests as requests } from "../schema";

export type ChangeRequestRow = typeof requests.$inferSelect;

export async function addChangeRequest(
  db: Db,
  request: { userId: string; kind: string; oldValue: string | null; newValue: string; reason: string | null },
): Promise<number> {
  const [result] = await db
    .insert(requests)
    .values({ ...request, status: "PENDING", createdAt: nowIso() })
    .$returningId();
  return result!.id;
}

export async function getChangeRequest(db: Db, requestId: number): Promise<ChangeRequestRow | null> {
  const [row] = await db.select().from(requests).where(eq(requests.id, requestId)).limit(1);
  return row ?? null;
}

/** Нерассмотренная заявка человека этого вида или null. */
export async function pendingChangeRequest(
  db: Db,
  userId: string,
  kind: string,
): Promise<ChangeRequestRow | null> {
  const [row] = await db
    .select()
    .from(requests)
    .where(and(eq(requests.userId, userId), eq(requests.kind, kind), eq(requests.status, "PENDING")))
    .limit(1);
  return row ?? null;
}

export async function setChangeRequestMessage(
  db: Db,
  requestId: number,
  channelId: string,
  messageId: string,
) {
  await db.update(requests).set({ channelId, messageId }).where(eq(requests.id, requestId));
}

/** Одобрить или отклонить заявку. Условный UPDATE: из двух одновременных решений проходит одно. */
export async function reviewChangeRequest(
  db: Db,
  requestId: number,
  status: string,
  by: string,
  comment: string | null,
): Promise<boolean> {
  const [result] = await db
    .update(requests)
    .set({ status, reviewedBy: by, reviewComment: comment, reviewedAt: nowIso() })
    .where(and(eq(requests.id, requestId), eq(requests.status, "PENDING")));
  return result.affectedRows > 0;
}

/** Заявка не дошла до руководства (сообщение не отправилось): закрываем, чтобы можно было подать снова. */
export async function cancelChangeRequest(db: Db, requestId: number): Promise<void> {
  await db
    .update(requests)
    .set({ status: "CANCELLED", reviewedAt: nowIso() })
    .where(and(eq(requests.id, requestId), eq(requests.status, "PENDING")));
}
