/**
 * Схема снимка бэкапа (файл SQLite), построенная из schema.ts: новые таблицы и колонки попадают
 * в бэкап сами. Снимок — контейнер данных: только колонки, типы, NOT NULL и первичные ключи,
 * без индексов и внешних ключей.
 */
import { is } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import * as schema from "./schema";

export interface SnapshotColumn {
  name: string;
  /** Тип в SQLite: INTEGER (в т. ч. Discord ID), REAL или TEXT. */
  type: "INTEGER" | "REAL" | "TEXT";
  notNull: boolean;
}

export interface SnapshotTable {
  name: string;
  columns: readonly SnapshotColumn[];
  primaryKey: readonly string[];
  /** INTEGER PRIMARY KEY AUTOINCREMENT (id). */
  autoincrement: boolean;
}

/** Служебная таблица снимка: формат, ревизия схемы, время. */
export const SNAPSHOT_META_TABLE = "_backup";
/** 1 — снимок старого бота (схема Alembic, alembic_version), 2 — снимок по schema.ts с таблицей _backup. */
export const SNAPSHOT_FORMAT = 2;

function sqliteType(mysqlType: string): SnapshotColumn["type"] {
  const type = mysqlType.toLowerCase();
  if (/int/.test(type)) return "INTEGER";
  if (/float|double|decimal|real/.test(type)) return "REAL";
  return "TEXT";
}

function build(): SnapshotTable[] {
  const tables: (SnapshotTable & { parents: string[] })[] = [];
  for (const value of Object.values(schema) as unknown[]) {
    if (!is(value, MySqlTable)) continue;
    const config = getTableConfig(value);
    const primaryKey = config.columns.filter((c) => c.primary).map((c) => c.name);
    for (const pk of config.primaryKeys) primaryKey.push(...pk.columns.map((c) => c.name));
    const auto = config.columns.find((c) => c.primary && "autoIncrement" in c && Boolean(c.autoIncrement));
    tables.push({
      name: config.name,
      columns: config.columns.map((c) => ({
        name: c.name,
        type: sqliteType(c.getSQLType()),
        notNull: c.notNull || primaryKey.includes(c.name),
      })),
      primaryKey,
      autoincrement: auto !== undefined,
      parents: config.foreignKeys
        .map((fk) => getTableConfig(fk.reference().foreignTable).name)
        .filter((name) => name !== config.name),
    });
  }
  // Родительские таблицы раньше дочерних: так строки можно вставлять и с включёнными внешними ключами.
  const sorted: SnapshotTable[] = [];
  const done = new Set<string>();
  const visit = (table: (typeof tables)[number]) => {
    if (done.has(table.name)) return;
    done.add(table.name);
    for (const parent of table.parents) {
      const found = tables.find((t) => t.name === parent);
      if (found) visit(found);
    }
    const { parents: _parents, ...rest } = table;
    sorted.push(rest);
  };
  for (const table of [...tables].sort((a, b) => a.name.localeCompare(b.name))) visit(table);
  return sorted;
}

/** Таблицы schema.ts в порядке зависимостей (родители раньше). */
export const SNAPSHOT_TABLES: readonly SnapshotTable[] = build();

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** CREATE TABLE для снимка SQLite. */
export function snapshotDdl(table: SnapshotTable): string {
  const lines = table.columns.map((c) => {
    if (table.autoincrement && table.primaryKey.length === 1 && table.primaryKey[0] === c.name) {
      return `${quote(c.name)} INTEGER PRIMARY KEY AUTOINCREMENT`;
    }
    return `${quote(c.name)} ${c.type}${c.notNull ? " NOT NULL" : ""}`;
  });
  if (!table.autoincrement && table.primaryKey.length > 0) {
    lines.push(`PRIMARY KEY (${table.primaryKey.map(quote).join(", ")})`);
  }
  return `CREATE TABLE ${quote(table.name)} (\n  ${lines.join(",\n  ")}\n)`;
}
