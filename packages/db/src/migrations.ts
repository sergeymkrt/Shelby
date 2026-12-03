/**
 * Миграции схемы Drizzle (drizzle/). Схемой владеет новый бот: старый бот и Alembic больше её не меняют.
 *
 * Первая миграция, 0000_baseline, — схема базы старого бота после Alembic 0013_transport. На этой базе
 * её выполнять нельзя (таблицы уже есть), поэтому applyMigrations помечает её применённой, если в базе
 * есть таблицы, но нет ни одной записи Drizzle. Пустую базу (локальную, тестовую) создаёт целиком.
 */
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/mysql2/migrator";
import type { RowDataPacket } from "mysql2";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import journal from "../drizzle/meta/_journal.json";
import type { Database, Db } from "./client";

/** Таблица, где Drizzle помнит применённые миграции (как alembic_version у старого бота). */
export const MIGRATIONS_TABLE = "__drizzle_migrations";
/** Ревизия Alembic, на которой закончил старый бот: под неё написана 0000_baseline. */
export const BASELINE_ALEMBIC_REVISION = "0013_transport";
/** Таблицы не из schema.ts: служебные, их не сверяем и не очищаем в тестах. */
export const SERVICE_TABLES = ["alembic_version", MIGRATIONS_TABLE] as const;

/** Папка с миграциями в исходниках пакета. Есть только при запуске из репозитория (pre-deploy, тесты). */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Последняя миграция в коде (из drizzle/meta/_journal.json, попадает в бандл бота). */
export const LATEST_MIGRATION = journal.entries.at(-1)!.tag;

export interface MigrationLog {
  info(message: string): void;
}

async function rows<T>(database: Database, text: string, values?: unknown[]): Promise<T[]> {
  return (await database.pool.query<RowDataPacket[]>(text, values))[0] as T[];
}

/**
 * Применяет новые миграции из `folder`. На базе старого бота сначала помечает 0000_baseline применённой
 * (только если в alembic_version стоит BASELINE_ALEMBIC_REVISION, иначе ошибка: схема могла разойтись).
 * Возвращает теги применённых в этот раз миграций.
 */
export async function applyMigrations(
  database: Database,
  { folder = MIGRATIONS_FOLDER, log = console }: { folder?: string; log?: MigrationLog } = {},
): Promise<string[]> {
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  // readMigrationFiles идёт по журналу по порядку, но тегов не возвращает.
  const tags = (
    JSON.parse(readFileSync(`${folder}/meta/_journal.json`, "utf8")) as typeof journal
  ).entries.map((entry) => entry.tag);

  // Та же таблица, что создаёт migrate() из drizzle-orm.
  await database.pool.query(
    `create table if not exists \`${MIGRATIONS_TABLE}\` (id serial primary key, hash text not null, created_at bigint)`,
  );
  const before = await rows<{ created_at: string | number }>(
    database,
    `select created_at from \`${MIGRATIONS_TABLE}\``,
  );

  if (before.length === 0) {
    const tables = await rows<{ name: string }>(
      database,
      `select TABLE_NAME name from information_schema.TABLES
       where TABLE_SCHEMA = DATABASE() and TABLE_TYPE = 'BASE TABLE' and TABLE_NAME not in (?, ?)`,
      [...SERVICE_TABLES],
    );
    if (tables.length > 0) {
      const revision = await alembicRevision(database);
      if (revision !== BASELINE_ALEMBIC_REVISION) {
        throw new Error(
          `В базе ${tables.length} таблиц без миграций Drizzle, ревизия Alembic ${revision ?? "не найдена"}, ` +
            `а 0000_baseline написана под ${BASELINE_ALEMBIC_REVISION}. Сверь схему (check-schema) и разберись вручную.`,
        );
      }
      const baseline = migrations[0]!;
      await database.pool.query(`insert into \`${MIGRATIONS_TABLE}\` (hash, created_at) values (?, ?)`, [
        baseline.hash,
        baseline.folderMillis,
      ]);
      log.info(`База старого бота (Alembic ${revision}): ${tags[0]} помечена применённой без выполнения.`);
    }
  }

  const last = Math.max(
    0,
    ...(
      await rows<{ created_at: string | number }>(database, `select created_at from \`${MIGRATIONS_TABLE}\``)
    ).map((row) => Number(row.created_at)),
  );
  const pending = migrations.flatMap((migration, i) => (migration.folderMillis > last ? [tags[i]!] : []));

  await migrate(database.db, { migrationsFolder: folder, migrationsTable: MIGRATIONS_TABLE });
  for (const tag of pending) log.info(`Применена миграция ${tag}`);
  return pending;
}

async function alembicRevision(database: Database): Promise<string | null> {
  try {
    const result = await rows<{ version_num: string }>(database, "select version_num from alembic_version");
    return result[0]?.version_num ?? null;
  } catch {
    return null;
  }
}

/**
 * Последняя применённая миграция Drizzle (тег из журнала, например 0000_baseline) или null, если
 * миграций в базе нет. Только чтение.
 */
export async function schemaRevision(db: Db): Promise<string | null> {
  try {
    const result = (await db.execute(
      sql`select max(created_at) as last from ${sql.identifier(MIGRATIONS_TABLE)}`,
    )) as unknown as [{ last: string | number | null }[]];
    const last = result[0]?.[0]?.last;
    if (last === null || last === undefined) return null;
    const entry = journal.entries.find((e) => e.when === Number(last));
    return entry?.tag ?? `неизвестная (${last})`;
  } catch {
    return null;
  }
}
