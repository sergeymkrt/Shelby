/** Напоминания по расписанию (`reminders`): правит сайт, отправляет бот. */
import { and, asc, eq, isNotNull, lte } from "drizzle-orm";
import type { Db } from "../client";
import { reminders } from "../schema";

export type ReminderRow = typeof reminders.$inferSelect;
export type ReminderInput = Omit<
  typeof reminders.$inferInsert,
  "id" | "lastSentAt" | "lastError" | "sentCount" | "createdAt" | "updatedAt" | "createdBy"
>;

export async function listReminders(db: Db): Promise<ReminderRow[]> {
  return db.select().from(reminders).orderBy(asc(reminders.id));
}

export async function getReminder(db: Db, id: number): Promise<ReminderRow | null> {
  const [row] = await db.select().from(reminders).where(eq(reminders.id, id)).limit(1);
  return row ?? null;
}

export async function createReminder(
  db: Db,
  actorId: string,
  input: ReminderInput,
  now = new Date(),
): Promise<number> {
  const at = now.toISOString();
  const [res] = await db
    .insert(reminders)
    .values({ ...input, createdBy: actorId, createdAt: at, updatedAt: at });
  return Number(res.insertId);
}

/** Правка: ошибка последней отправки сбрасывается. */
export async function updateReminder(
  db: Db,
  id: number,
  input: ReminderInput,
  now = new Date(),
): Promise<boolean> {
  const [res] = await db
    .update(reminders)
    .set({ ...input, lastError: null, updatedAt: now.toISOString() })
    .where(eq(reminders.id, id));
  return res.affectedRows > 0;
}

export async function setReminderEnabled(
  db: Db,
  id: number,
  enabled: boolean,
  nextAt: string | null,
  now = new Date(),
) {
  const [res] = await db
    .update(reminders)
    .set({ enabled: enabled ? 1 : 0, nextAt, updatedAt: now.toISOString() })
    .where(eq(reminders.id, id));
  return res.affectedRows > 0;
}

export async function deleteReminder(db: Db, id: number): Promise<boolean> {
  const [res] = await db.delete(reminders).where(eq(reminders.id, id));
  return res.affectedRows > 0;
}

/** Включённые напоминания, которым пора (next_at <= now). */
export async function dueReminders(db: Db, now: Date): Promise<ReminderRow[]> {
  return db
    .select()
    .from(reminders)
    .where(
      and(eq(reminders.enabled, 1), isNotNull(reminders.nextAt), lte(reminders.nextAt, now.toISOString())),
    )
    .orderBy(asc(reminders.nextAt))
    .limit(20);
}

/**
 * Забрать напоминание к отправке: next_at переносится на следующее время, только если он не изменился.
 * false — уже забрал другой процесс или правка на сайте.
 */
export async function claimReminder(
  db: Db,
  row: Pick<ReminderRow, "id" | "nextAt">,
  next: string | null,
): Promise<boolean> {
  const [res] = await db
    .update(reminders)
    .set({ nextAt: next })
    .where(and(eq(reminders.id, row.id), eq(reminders.nextAt, row.nextAt!)));
  return res.affectedRows > 0;
}

export async function finishReminder(
  db: Db,
  id: number,
  error: string | null,
  now = new Date(),
): Promise<void> {
  const [row] = await db.select({ n: reminders.sentCount }).from(reminders).where(eq(reminders.id, id));
  await db
    .update(reminders)
    .set(
      error
        ? { lastError: error.slice(0, 500) }
        : { lastError: null, lastSentAt: now.toISOString(), sentCount: (row?.n ?? 0) + 1 },
    )
    .where(eq(reminders.id, id));
}
