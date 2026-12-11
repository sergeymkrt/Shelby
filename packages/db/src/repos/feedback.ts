/** Замечания тестеров и пользователей (site_feedback): подача, списки, смена статуса с ответом автору. */
import type { FeedbackInput, FeedbackStatus } from "@shelby/core/site";
import { and, count, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "../client";
import { siteFeedback } from "../schema";

export interface FeedbackRow {
  id: number;
  authorId: string;
  authorName: string;
  kind: string;
  page: string;
  text: string;
  files: string[];
  status: string;
  reply: string | null;
  handledBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const files = (raw: string): string[] => {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
};
const toRow = (r: typeof siteFeedback.$inferSelect): FeedbackRow => ({ ...r, files: files(r.files) });

export async function createFeedback(
  db: Db,
  input: FeedbackInput & { authorId: string; authorName: string },
  now = new Date(),
): Promise<number> {
  const [res] = await db.insert(siteFeedback).values({
    authorId: input.authorId,
    authorName: input.authorName.slice(0, 100),
    kind: input.kind,
    page: input.page,
    text: input.text,
    files: JSON.stringify(input.files),
    status: "new",
    createdAt: now,
    updatedAt: now,
  });
  return res.insertId;
}

/** Сколько замечаний человек отправил за последние сутки (защита от спама уведомлениями). */
export async function countRecentFeedback(db: Db, authorId: string, now = new Date()): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(siteFeedback)
    .where(
      and(
        eq(siteFeedback.authorId, authorId),
        sql`${siteFeedback.createdAt} > ${new Date(now.getTime() - 86_400_000)}`,
      ),
    );
  return Number(row?.n ?? 0);
}

export async function getFeedback(db: Db, id: number): Promise<FeedbackRow | null> {
  const [r] = await db.select().from(siteFeedback).where(eq(siteFeedback.id, id));
  return r ? toRow(r) : null;
}

/** Список для разбора: по статусам, новые сверху; `before` — страница «раньше». */
export async function listFeedback(
  db: Db,
  opts: { statuses?: readonly string[]; before?: number; limit?: number } = {},
): Promise<FeedbackRow[]> {
  const where = and(
    opts.statuses?.length ? inArray(siteFeedback.status, [...opts.statuses]) : undefined,
    opts.before ? lt(siteFeedback.id, opts.before) : undefined,
  );
  const rows = await db
    .select()
    .from(siteFeedback)
    .where(where)
    .orderBy(desc(siteFeedback.id))
    .limit(opts.limit ?? 50);
  return rows.map(toRow);
}

export async function listFeedbackOf(db: Db, authorId: string, limit = 30): Promise<FeedbackRow[]> {
  const rows = await db
    .select()
    .from(siteFeedback)
    .where(eq(siteFeedback.authorId, authorId))
    .orderBy(desc(siteFeedback.id))
    .limit(limit);
  return rows.map(toRow);
}

export async function countFeedbackByStatus(db: Db): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: siteFeedback.status, n: count() })
    .from(siteFeedback)
    .groupBy(siteFeedback.status);
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

/** Смена статуса и ответа. Возвращает прежнюю запись или null, если нет такой. */
export async function setFeedbackStatus(
  db: Db,
  id: number,
  input: { status: FeedbackStatus; reply: string | null },
  by: string,
  now = new Date(),
): Promise<FeedbackRow | null> {
  const before = await getFeedback(db, id);
  if (!before) return null;
  await db
    .update(siteFeedback)
    .set({ status: input.status, reply: input.reply, handledBy: by, updatedAt: now })
    .where(eq(siteFeedback.id, id));
  return before;
}
