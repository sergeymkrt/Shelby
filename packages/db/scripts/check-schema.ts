/**
 * Сверка схемы Drizzle (src/schema.ts) с живой базой MySQL. Только читает: information_schema
 * и по одной строке из каждой таблицы. Схему не меняет.
 *
 *   DATABASE_URL=mysql://… pnpm bot:check-schema   (локально с packages/db/.env — pnpm bot:check-schema:dev)
 *
 * Проверяет: набор таблиц, порядок и типы колонок, NULL, значения по умолчанию, AUTO_INCREMENT,
 * первичные ключи, индексы и уникальные ключи (по именам), внешние ключи, ENGINE и collation таблиц.
 * Выход с кодом 1, если есть расхождения.
 */
import { is } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import type { RowDataPacket } from "mysql2";
import { createDatabase } from "../src/client";
import { SERVICE_TABLES } from "../src/migrations";
import * as schema from "../src/schema";

const IGNORED_TABLES = new Set<string>(SERVICE_TABLES);
const EXPECTED_ENGINE = "InnoDB";
const EXPECTED_COLLATION = "utf8mb4_unicode_ci";

interface Column {
  name: string;
  type: string;
  notNull: boolean;
  default: string | null;
  autoincrement: boolean;
}
interface Table {
  columns: Column[];
  primaryKey: string[];
  /** имя → "unique:col1,col2" или "index:col1,col2" */
  indexes: Map<string, string>;
  /** имя → "col1,col2 -> table(col1,col2) on delete X" */
  foreignKeys: Map<string, string>;
}

function normalizeType(type: string): string {
  // MySQL 8 не пишет ширину у целых (int, bigint); MariaDB и MySQL 5.7 пишут int(11), bigint(20).
  // BOOLEAN в MySQL — синоним tinyint(1): в базе он так и записан.
  const t = type.toLowerCase();
  if (t === "boolean") return "tinyint";
  return t.replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/, "$1");
}

/** Значение по умолчанию из Drizzle: true/false у BOOLEAN в базе хранятся как 1/0. */
function drizzleDefault(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? "1" : "0";
  return String(value);
}

function normalizeDefault(value: string | null): string | null {
  if (value === null || value === "NULL") return null;
  return value.replace(/^'(.*)'$/, "$1");
}

function fromDrizzle(): Map<string, Table> {
  const result = new Map<string, Table>();
  for (const value of Object.values(schema) as unknown[]) {
    if (!is(value, MySqlTable)) continue;
    const config = getTableConfig(value);
    const primaryKey = config.columns.filter((c) => c.primary).map((c) => c.name);
    for (const pk of config.primaryKeys) primaryKey.push(...pk.columns.map((c) => c.name));
    const indexes = new Map<string, string>();
    for (const index of config.indexes) {
      const columns = index.config.columns.map((c) => ("name" in c ? c.name : String(c))).join(",");
      indexes.set(index.config.name, `${index.config.unique ? "unique" : "index"}:${columns}`);
    }
    for (const constraint of config.uniqueConstraints) {
      indexes.set(constraint.name!, `unique:${constraint.columns.map((c) => c.name).join(",")}`);
    }
    for (const column of config.columns) {
      if (column.isUnique && column.uniqueName) indexes.set(column.uniqueName, `unique:${column.name}`);
    }
    const foreignKeys = new Map<string, string>();
    for (const fk of config.foreignKeys) {
      const ref = fk.reference();
      const target = getTableConfig(ref.foreignTable).name;
      const onDelete = (fk.onDelete ?? "no action").toUpperCase();
      foreignKeys.set(
        fk.getName(),
        `${ref.columns.map((c) => c.name).join(",")} -> ${target}(${ref.foreignColumns.map((c) => c.name).join(",")}) on delete ${onDelete}`,
      );
    }
    result.set(config.name, {
      columns: config.columns.map((c) => ({
        name: c.name,
        type: normalizeType(c.getSQLType()),
        notNull: c.notNull || c.primary || primaryKey.includes(c.name),
        default: drizzleDefault(c.default),
        autoincrement: "autoIncrement" in c && Boolean(c.autoIncrement),
      })),
      primaryKey,
      indexes,
      foreignKeys,
    });
  }
  return result;
}

async function fromDatabase(query: <T>(sql: string) => Promise<T[]>): Promise<{
  tables: Map<string, Table>;
  options: Map<string, { engine: string; collation: string }>;
}> {
  const tables = new Map<string, Table>();
  const options = new Map<string, { engine: string; collation: string }>();
  const where = "TABLE_SCHEMA = DATABASE()";

  for (const row of await query<{ name: string; engine: string; collation: string }>(
    `select TABLE_NAME name, ENGINE engine, TABLE_COLLATION collation from information_schema.TABLES where ${where} and TABLE_TYPE = 'BASE TABLE'`,
  )) {
    if (IGNORED_TABLES.has(row.name)) continue;
    options.set(row.name, { engine: row.engine, collation: row.collation });
    tables.set(row.name, { columns: [], primaryKey: [], indexes: new Map(), foreignKeys: new Map() });
  }

  for (const row of await query<{
    table: string;
    name: string;
    type: string;
    nullable: string;
    def: string | null;
    extra: string;
  }>(
    `select TABLE_NAME \`table\`, COLUMN_NAME name, COLUMN_TYPE type, IS_NULLABLE nullable, COLUMN_DEFAULT def, EXTRA extra
     from information_schema.COLUMNS where ${where} order by TABLE_NAME, ORDINAL_POSITION`,
  )) {
    tables.get(row.table)?.columns.push({
      name: row.name,
      type: normalizeType(row.type),
      notNull: row.nullable === "NO",
      default: normalizeDefault(row.def),
      autoincrement: /auto_increment/i.test(row.extra),
    });
  }

  const grouped = new Map<string, { table: string; name: string; unique: boolean; columns: string[] }>();
  for (const row of await query<{ table: string; name: string; nonUnique: number; column: string }>(
    `select TABLE_NAME \`table\`, INDEX_NAME name, NON_UNIQUE nonUnique, COLUMN_NAME \`column\`
     from information_schema.STATISTICS where ${where} order by TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
  )) {
    const key = `${row.table}.${row.name}`;
    const entry = grouped.get(key) ?? {
      table: row.table,
      name: row.name,
      unique: Number(row.nonUnique) === 0,
      columns: [],
    };
    entry.columns.push(row.column);
    grouped.set(key, entry);
  }
  for (const index of grouped.values()) {
    const table = tables.get(index.table);
    if (!table) continue;
    if (index.name === "PRIMARY") table.primaryKey = index.columns;
    else table.indexes.set(index.name, `${index.unique ? "unique" : "index"}:${index.columns.join(",")}`);
  }

  const fks = new Map<
    string,
    { table: string; name: string; from: string[]; target: string; to: string[]; onDelete: string }
  >();
  for (const row of await query<{
    table: string;
    name: string;
    column: string;
    target: string;
    targetColumn: string;
    onDelete: string;
  }>(
    `select k.TABLE_NAME \`table\`, k.CONSTRAINT_NAME name, k.COLUMN_NAME \`column\`, k.REFERENCED_TABLE_NAME target,
            k.REFERENCED_COLUMN_NAME targetColumn, r.DELETE_RULE onDelete
     from information_schema.KEY_COLUMN_USAGE k
     join information_schema.REFERENTIAL_CONSTRAINTS r
       on r.CONSTRAINT_SCHEMA = k.TABLE_SCHEMA and r.CONSTRAINT_NAME = k.CONSTRAINT_NAME and r.TABLE_NAME = k.TABLE_NAME
     where k.TABLE_SCHEMA = DATABASE() and k.REFERENCED_TABLE_NAME is not null
     order by k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`,
  )) {
    const key = `${row.table}.${row.name}`;
    const entry = fks.get(key) ?? {
      table: row.table,
      name: row.name,
      from: [],
      target: row.target,
      to: [],
      onDelete: row.onDelete,
    };
    entry.from.push(row.column);
    entry.to.push(row.targetColumn);
    fks.set(key, entry);
  }
  for (const fk of fks.values()) {
    // RESTRICT и NO ACTION в InnoDB ведут себя одинаково.
    const onDelete = fk.onDelete === "RESTRICT" ? "NO ACTION" : fk.onDelete;
    tables
      .get(fk.table)
      ?.foreignKeys.set(
        fk.name,
        `${fk.from.join(",")} -> ${fk.target}(${fk.to.join(",")}) on delete ${onDelete}`,
      );
  }
  return { tables, options };
}

function compareMaps(
  problems: string[],
  where: string,
  what: string,
  expected: Map<string, string>,
  actual: Map<string, string>,
) {
  for (const [name, value] of expected) {
    const got = actual.get(name);
    if (got === undefined) problems.push(`${where}: ${what} ${name} (${value}) нет в базе`);
    else if (got !== value) problems.push(`${where}: ${what} ${name}: в схеме ${value}, в базе ${got}`);
  }
  for (const [name, value] of actual) {
    if (!expected.has(name)) problems.push(`${where}: ${what} ${name} (${value}) есть только в базе`);
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Задай DATABASE_URL");
  const database = createDatabase(url);
  const query = async <T>(text: string) => (await database.pool.query<RowDataPacket[]>(text))[0] as T[];
  const problems: string[] = [];
  const notes: string[] = [];
  try {
    console.log(`База: ${database.label}, ${await database.serverLabel()}`);
    const expected = fromDrizzle();
    const { tables: actual, options } = await fromDatabase(query);

    for (const name of expected.keys()) if (!actual.has(name)) problems.push(`таблицы ${name} нет в базе`);
    for (const name of actual.keys())
      if (!expected.has(name)) problems.push(`таблица ${name} есть только в базе`);

    for (const [name, want] of expected) {
      const got = actual.get(name);
      if (!got) continue;
      const opts = options.get(name)!;
      if (opts.engine !== EXPECTED_ENGINE)
        problems.push(`${name}: ENGINE ${opts.engine}, ожидается ${EXPECTED_ENGINE}`);
      if (opts.collation !== EXPECTED_COLLATION)
        problems.push(`${name}: collation ${opts.collation}, ожидается ${EXPECTED_COLLATION}`);

      const wantNames = want.columns.map((c) => c.name);
      const gotNames = got.columns.map((c) => c.name);
      if (wantNames.join(",") !== gotNames.join(",")) {
        const sameSet = [...wantNames].sort().join(",") === [...gotNames].sort().join(",");
        (sameSet ? notes : problems).push(
          `${name}: порядок/набор колонок отличается\n    схема: ${wantNames.join(", ")}\n    база:  ${gotNames.join(", ")}`,
        );
      }
      for (const column of want.columns) {
        const db = got.columns.find((c) => c.name === column.name);
        if (!db) continue;
        for (const key of ["type", "notNull", "default", "autoincrement"] as const) {
          if (column[key] !== db[key]) {
            problems.push(
              `${name}.${column.name}: ${key} в схеме ${JSON.stringify(column[key])}, в базе ${JSON.stringify(db[key])}`,
            );
          }
        }
      }
      if (want.primaryKey.join(",") !== got.primaryKey.join(",")) {
        problems.push(`${name}: первичный ключ в схеме (${want.primaryKey}), в базе (${got.primaryKey})`);
      }
      compareMaps(problems, name, "индекс", want.indexes, got.indexes);
      compareMaps(problems, name, "внешний ключ", want.foreignKeys, got.foreignKeys);
    }

    // Тестовый запрос к каждой таблице через Drizzle: типы колонок читаются без ошибок.
    for (const value of Object.values(schema) as unknown[]) {
      if (!is(value, MySqlTable) || !actual.has(getTableConfig(value).name)) continue;
      try {
        await database.db.select().from(value).limit(1);
      } catch (error) {
        problems.push(`${getTableConfig(value).name}: запрос через Drizzle упал: ${String(error)}`);
      }
    }
  } finally {
    await database.close();
  }

  for (const note of notes) console.log(`ЗАМЕЧАНИЕ ${note}`);
  if (problems.length > 0) {
    for (const problem of problems) console.log(`РАСХОЖДЕНИЕ ${problem}`);
    console.log(`\nРасхождений: ${problems.length}`);
    process.exitCode = 1;
  } else {
    console.log("Схема совпадает с базой.");
  }
}

await main();
