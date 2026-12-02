/** Заявки помощи с заданиями БП (database/bphelp.py старого бота). */
import { and, eq, lt } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { bpHelpTickets as tickets } from "../schema";

export type BpTicketRow = typeof tickets.$inferSelect;

export async function addBpTicket(
  db: Db,
  ticket: { authorId: string; title: string; description: string | null },
): Promise<number> {
  const [result] = await db
    .insert(tickets)
    .values({ ...ticket, status: "OPEN", createdAt: nowIso() })
    .$returningId();
  return result!.id;
}

export async function getBpTicket(db: Db, ticketId: number): Promise<BpTicketRow | null> {
  const [row] = await db.select().from(tickets).where(eq(tickets.id, ticketId)).limit(1);
  return row ?? null;
}

export async function getBpTicketByThread(db: Db, threadId: string): Promise<BpTicketRow | null> {
  const [row] = await db.select().from(tickets).where(eq(tickets.channelId, threadId)).limit(1);
  return row ?? null;
}

export async function setBpTicketMessage(db: Db, ticketId: number, channelId: string, messageId: string) {
  await db.update(tickets).set({ channelId, messageId }).where(eq(tickets.id, ticketId));
}

/** Закрывает заявку. Условный UPDATE: из двух одновременных нажатий проходит одно. */
export async function closeBpTicket(db: Db, ticketId: number, userId: string, at?: string): Promise<boolean> {
  const [result] = await db
    .update(tickets)
    .set({ status: "CLOSED", closedBy: userId, closedAt: at ?? nowIso() })
    .where(and(eq(tickets.id, ticketId), eq(tickets.status, "OPEN")));
  return result.affectedRows > 0;
}

export async function deleteBpTicket(db: Db, ticketId: number): Promise<boolean> {
  const [result] = await db.delete(tickets).where(eq(tickets.id, ticketId));
  return result.affectedRows > 0;
}

/** Удаляет заявки, созданные раньше cutoff (ISO): ночной сброс. */
export async function deleteBpTicketsBefore(db: Db, cutoff: string): Promise<number> {
  const [result] = await db.delete(tickets).where(lt(tickets.createdAt, cutoff));
  return result.affectedRows;
}
