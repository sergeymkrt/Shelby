import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { MySqlColumn, MySqlTable } from "drizzle-orm/mysql-core";

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * Текущее московское время в ISO, как `datetime.now(MSK_TZ).isoformat()` в старом боте:
 * `2026-11-27T12:34:56.789000+03:00`. Python пишет микросекунды (6 знаков), в JS есть только
 * миллисекунды, поэтому три последних знака — нули. Так время хранится во всех таблицах.
 */
export function nowIso(date: Date = new Date()): string {
  const msk = new Date(date.getTime() + MSK_OFFSET_MS);
  const base = msk.toISOString().slice(0, 19); // YYYY-MM-DDTHH:MM:SS
  const micros = `${String(msk.getUTCMilliseconds()).padStart(3, "0")}000`;
  return `${base}.${micros}+03:00`;
}

/**
 * Часть `ON DUPLICATE KEY UPDATE` для upsert, как `upsert()` старого бота на MySQL.
 *
 * - `update` — колонки, которые обновить: `["value", "updatedAt"]` значит `value = VALUES(value), …`.
 * - `update` пустой — «ничего не делать»: первичному ключу присваивается его же значение
 *   (INSERT IGNORE глушил бы и другие ошибки).
 *
 * Срабатывает на любом уникальном ключе таблицы (особенность MySQL).
 *
 * ```ts
 * await db.insert(settings).values(row).onDuplicateKeyUpdate(upsertSet(settings, ["value", "updatedAt"]));
 * ```
 */
export function upsertSet<T extends MySqlTable>(
  table: T,
  update: (keyof T["_"]["columns"] & string)[] = [],
): { set: Record<string, SQL> } {
  const columns = getTableColumns(table) as Record<string, MySqlColumn>;
  const keys = update.length > 0 ? update : [primaryKeyName(columns)];
  const set: Record<string, SQL> = {};
  for (const key of keys) {
    const column = columns[key];
    if (!column) throw new Error(`Нет колонки ${key}`);
    set[key] = sql`values(${sql.identifier(column.name)})`;
  }
  return { set };
}

function primaryKeyName(columns: Record<string, MySqlColumn>): string {
  const entry = Object.entries(columns).find(([, column]) => column.primary);
  if (entry) return entry[0];
  // Составной первичный ключ (primaryKey({ columns })) колонки не помечает: берём первую колонку.
  const first = Object.keys(columns)[0];
  if (!first) throw new Error("В таблице нет колонок");
  return first;
}
