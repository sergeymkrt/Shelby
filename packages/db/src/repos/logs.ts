import type { Db } from "../client";
import { nowIso } from "../helpers";
import { logs } from "../schema";

export interface LogRow {
  category: string;
  action: string;
  userId?: string | null;
  actorId?: string | null;
  targetId?: string | null;
  message?: string | null;
  /** JSON-строка (dumpsPy), как у старого бота. */
  metadata?: string | null;
  jumpLink?: string | null;
}

/** Запись в таблицу logs (database/logs.py → add_log). */
export async function addLog(db: Db, row: LogRow): Promise<void> {
  await db.insert(logs).values({
    category: row.category,
    action: row.action,
    userId: row.userId ?? null,
    actorId: row.actorId ?? null,
    targetId: row.targetId ?? null,
    message: row.message ?? null,
    metadata: row.metadata ?? null,
    jumpLink: row.jumpLink ?? null,
    createdAt: nowIso(),
  });
}
