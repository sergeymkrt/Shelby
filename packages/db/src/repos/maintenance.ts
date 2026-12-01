/** Служебные запросы для /бот → «Здоровье» (database/maintenance.py старого бота). */
import { and, count, desc, eq, gte, is, sql } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import type { Db } from "../client";
import * as schema from "../schema";
import { logs } from "../schema";

/** Размер базы в байтах по данным MySQL или null. */
export async function databaseSize(db: Db): Promise<number | null> {
  const rows = (await db.execute(
    sql`SELECT SUM(data_length + index_length) AS size FROM information_schema.tables WHERE table_schema = DATABASE()`,
  )) as unknown as [{ size: string | number | null }[]];
  const value = rows[0]?.[0]?.size;
  return value === null || value === undefined ? null : Number(value);
}

/** Число строк в каждой таблице схемы. Таблицы, которой нет в базе, в ответе не будет. */
export async function tableRowCounts(db: Db): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of Object.values(schema) as unknown[]) {
    if (!is(table, MySqlTable)) continue;
    try {
      const [row] = await db.select({ n: count() }).from(table);
      counts[getTableConfig(table).name] = Number(row?.n ?? 0);
    } catch {
      // таблицы нет — пропускаем, как старый бот
    }
  }
  return counts;
}

export interface ErrorStats {
  total: number;
  byAction: [string, number][];
  last: { action: string; message: string | null; createdAt: string } | null;
}

/** Ошибки (логи категории errors) с момента sinceIso: всего, самые частые action и последняя. */
export async function errorStats(db: Db, sinceIso: string, top = 3): Promise<ErrorStats> {
  const recent = and(eq(logs.category, "errors"), gte(logs.createdAt, sinceIso));
  const [totalRow] = await db.select({ n: count() }).from(logs).where(recent);
  const n = count();
  const byAction = await db
    .select({ action: logs.action, n })
    .from(logs)
    .where(recent)
    .groupBy(logs.action)
    .orderBy(desc(n))
    .limit(top);
  const [last] = await db
    .select({ action: logs.action, message: logs.message, createdAt: logs.createdAt })
    .from(logs)
    .where(eq(logs.category, "errors"))
    .orderBy(desc(logs.id))
    .limit(1);
  return {
    total: Number(totalRow?.n ?? 0),
    byAction: byAction.map((row) => [row.action, Number(row.n)]),
    last: last ?? null,
  };
}

/** Текущая миграция Alembic (например, 0012_bp_help) или null. Только чтение: alembic_version не трогаем. */
export async function schemaRevision(db: Db): Promise<string | null> {
  try {
    const rows = (await db.execute(sql`SELECT version_num FROM alembic_version`)) as unknown as [
      { version_num: string }[],
    ];
    return rows[0]?.[0]?.version_num ?? null;
  } catch {
    return null;
  }
}
