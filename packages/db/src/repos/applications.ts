/** Заявки в семью (database/applications.py старого бота). */
import { and, desc, eq, gte, inArray, isNotNull, lt, or, type SQL } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { applications as apps } from "../schema";

export type ApplicationRow = typeof apps.$inferSelect;

/** Статусы, при которых заявка ещё не решена. */
export const OPEN_STATUSES = ["draft", "pending", "claimed"];
export const CLOSED_STATUSES = ["accepted", "rejected", "cancelled"];

export async function getApplication(db: Db, appId: number): Promise<ApplicationRow | null> {
  const [row] = await db.select().from(apps).where(eq(apps.id, appId)).limit(1);
  return row ?? null;
}

export async function getApplicationByThread(db: Db, threadId: string): Promise<ApplicationRow | null> {
  const [row] = await db.select().from(apps).where(eq(apps.threadId, threadId)).limit(1);
  return row ?? null;
}

export async function getOpenApplication(db: Db, discordId: string): Promise<ApplicationRow | null> {
  const [row] = await db
    .select()
    .from(apps)
    .where(and(eq(apps.discordId, discordId), inArray(apps.status, OPEN_STATUSES)))
    .orderBy(desc(apps.id))
    .limit(1);
  return row ?? null;
}

/** Нерешённые заявки с веткой, новые сверху: для /заявка-перехватить. */
export async function listOpenApplicationsWithThreads(db: Db): Promise<ApplicationRow[]> {
  return db
    .select()
    .from(apps)
    .where(and(inArray(apps.status, OPEN_STATUSES), isNotNull(apps.threadId)))
    .orderBy(desc(apps.id));
}

export async function getDraft(db: Db, discordId: string): Promise<ApplicationRow | null> {
  const [row] = await db
    .select()
    .from(apps)
    .where(and(eq(apps.discordId, discordId), eq(apps.status, "draft")))
    .orderBy(desc(apps.id))
    .limit(1);
  return row ?? null;
}

export async function createOrUpdateDraft(
  db: Db,
  draft: {
    discordId: string;
    username: string;
    globalName: string;
    age: number | null;
    faction: string;
    realName: string;
    birthday: string | null;
  },
): Promise<ApplicationRow> {
  const ts = nowIso();
  const { discordId, ...fields } = draft;
  const existing = await getDraft(db, discordId);
  let appId: number;
  if (existing) {
    appId = existing.id;
    await db
      .update(apps)
      .set({ ...fields, updatedAt: ts })
      .where(eq(apps.id, appId));
  } else {
    const [result] = await db
      .insert(apps)
      .values({ discordId, status: "draft", ...fields, createdAt: ts, updatedAt: ts })
      .$returningId();
    appId = result!.id;
  }
  return (await getApplication(db, appId))!;
}

async function update(db: Db, appId: number, values: Partial<typeof apps.$inferInsert>): Promise<void> {
  await db
    .update(apps)
    .set({ ...values, updatedAt: nowIso() })
    .where(eq(apps.id, appId));
}

export const finalizeDraft = (
  db: Db,
  appId: number,
  fields: { threadId: string; static: string; inGameNick: string; source: string },
) => update(db, appId, { ...fields, status: "pending" });

export const setApplicationMessage = (db: Db, appId: number, messageId: string) =>
  update(db, appId, { messageId });

export const setApplicationClaim = (db: Db, appId: number, staffId: string) =>
  update(db, appId, { claimedBy: staffId, status: "claimed" });

export const setApplicationAccepted = (db: Db, appId: number, staffId: string) =>
  update(db, appId, { acceptedBy: staffId, status: "accepted" });

export const setApplicationRejected = (db: Db, appId: number, staffId: string, reason: string) =>
  update(db, appId, { rejectedBy: staffId, rejectReason: reason, status: "rejected" });

/** Время последнего отказа (ISO) для КД на подачу заявки, или null. */
export async function lastRejectedAt(db: Db, discordId: string): Promise<string | null> {
  const [row] = await db
    .select({ updatedAt: apps.updatedAt })
    .from(apps)
    .where(and(eq(apps.discordId, discordId), eq(apps.status, "rejected")))
    .orderBy(desc(apps.updatedAt))
    .limit(1);
  return row?.updatedAt ?? null;
}

/** Закрывает черновики и открытые заявки ушедшего участника. Возвращает закрытые заявки. */
export async function cancelOpenApplications(db: Db, discordId: string): Promise<ApplicationRow[]> {
  const isOpen = and(eq(apps.discordId, discordId), inArray(apps.status, OPEN_STATUSES));
  const rows = await db.select().from(apps).where(isOpen);
  if (rows.length > 0) await db.update(apps).set({ status: "cancelled", updatedAt: nowIso() }).where(isOpen);
  return rows;
}

/**
 * Решения по заявкам (принята / отклонена) за период [since, until) по времени решения, новые первыми.
 * staffId — только решения этого человека. Время решения — updated_at: после решения заявка не меняется.
 */
export async function recruiterDecisions(
  db: Db,
  filter: { since?: string | null; until?: string | null; staffId?: string | null } = {},
) {
  const accepted = eq(apps.status, "accepted");
  const rejected = eq(apps.status, "rejected");
  const conditions: SQL[] = [or(accepted, rejected)!];
  if (filter.since) conditions.push(gte(apps.updatedAt, filter.since));
  if (filter.until) conditions.push(lt(apps.updatedAt, filter.until));
  if (filter.staffId) {
    conditions.push(
      or(
        and(accepted, eq(apps.acceptedBy, filter.staffId)),
        and(rejected, eq(apps.rejectedBy, filter.staffId)),
      )!,
    );
  }
  return db
    .select({
      id: apps.id,
      discordId: apps.discordId,
      status: apps.status,
      acceptedBy: apps.acceptedBy,
      rejectedBy: apps.rejectedBy,
      rejectReason: apps.rejectReason,
      updatedAt: apps.updatedAt,
    })
    .from(apps)
    .where(and(...conditions))
    .orderBy(desc(apps.updatedAt), desc(apps.id));
}
