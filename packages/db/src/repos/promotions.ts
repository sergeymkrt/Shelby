/** Заявки на повышение после смены фамилии (modules/promotions.ts бота семьи). */
import { and, eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { promotionRequests as requests } from "../schema";

export type PromotionRequestRow = typeof requests.$inferSelect;

export async function addPromotionRequest(
  db: Db,
  request: { userId: string; oldNick: string | null; newNick: string; screenshotName: string | null },
): Promise<number> {
  const [result] = await db
    .insert(requests)
    .values({ ...request, status: "PENDING", createdAt: nowIso() })
    .$returningId();
  return result!.id;
}

export async function getPromotionRequest(db: Db, requestId: number): Promise<PromotionRequestRow | null> {
  const [row] = await db.select().from(requests).where(eq(requests.id, requestId)).limit(1);
  return row ?? null;
}

/** Нерассмотренная заявка человека или null. */
export async function pendingPromotionRequest(db: Db, userId: string): Promise<PromotionRequestRow | null> {
  const [row] = await db
    .select()
    .from(requests)
    .where(and(eq(requests.userId, userId), eq(requests.status, "PENDING")))
    .limit(1);
  return row ?? null;
}

export async function setPromotionRequestMessage(
  db: Db,
  requestId: number,
  channelId: string,
  messageId: string,
): Promise<void> {
  await db.update(requests).set({ channelId, messageId }).where(eq(requests.id, requestId));
}

/**
 * Одобрить или отклонить заявку. Условный UPDATE: из двух одновременных решений проходит одно.
 * givenRoles — ID выданных ролей (при одобрении).
 */
export async function reviewPromotionRequest(
  db: Db,
  requestId: number,
  decision: { status: "APPROVED" | "REJECTED"; by: string; comment: string | null; givenRoles?: string[] },
): Promise<boolean> {
  const [result] = await db
    .update(requests)
    .set({
      status: decision.status,
      reviewedBy: decision.by,
      reviewComment: decision.comment,
      givenRoles: decision.givenRoles ? JSON.stringify(decision.givenRoles) : null,
      reviewedAt: nowIso(),
    })
    .where(and(eq(requests.id, requestId), eq(requests.status, "PENDING")));
  return result.affectedRows > 0;
}

/** Заявка не дошла до канала (сообщение не отправилось) или заявитель ушёл: закрываем. */
export async function cancelPromotionRequest(db: Db, requestId: number): Promise<void> {
  await db
    .update(requests)
    .set({ status: "CANCELLED", reviewedAt: nowIso() })
    .where(and(eq(requests.id, requestId), eq(requests.status, "PENDING")));
}

/** ID выданных ролей из колонки given_roles. */
export function parseGivenRoles(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}
