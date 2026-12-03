/**
 * Миграции схемы Drizzle (drizzle/).
 *
 * Первая миграция, 0000_baseline, — схема базы старого бота после Alembic 0013_transport; на проде она
 * помечена применённой без выполнения (2026-12-03), 0001 удалила таблицу alembic_version. Пустую базу
 * (локальную, тестовую, для восстановления) applyMigrations создаёт целиком, а базу с таблицами, но без
 * записей Drizzle, не трогает: её схема неизвестна.
 */
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/mysql2/migrator";
import type { RowDataPacket } from "mysql2";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import journal from "../drizzle/meta/_journal.json";
import type { Database, Db } from "./client";

/** Таблица, где Drizzle помнит применённые миграции. */
export const MIGRATIONS_TABLE = "__drizzle_migrations";
/** Таблицы не из schema.ts: служебные, их не сверяем и не очищаем в тестах. */
export const SERVICE_TABLES = [MIGRATIONS_TABLE] as const;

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
 * Применяет новые миграции из `folder`. Возвращает теги применённых в этот раз миграций. Ошибка, если
 * в базе есть таблицы, но нет ни одной записи Drizzle.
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
       where TABLE_SCHEMA = DATABASE() and TABLE_TYPE = 'BASE TABLE' and TABLE_NAME <> ?`,
      [MIGRATIONS_TABLE],
    );
    if (tables.length > 0) {
      throw new Error(
        `В базе ${tables.length} таблиц, но нет ни одной миграции Drizzle: схема неизвестна. ` +
          "Миграции применяются к пустой базе или к базе, которую уже ведут миграции. Сверь схему (check-schema) и разберись вручную.",
      );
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
