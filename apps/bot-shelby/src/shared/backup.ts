/**
 * Бэкап базы в S3-бакет: снимок в файл SQLite, gzip, загрузка, ротация старых копий; восстановление снимка в MySQL.
 *
 * Снимок — файл SQLite со всеми таблицами schema.ts (SNAPSHOT_TABLES) и служебной таблицей _backup
 * (формат, ревизия схемы, время). Чтение из MySQL — одной транзакцией с согласованным снимком.
 * Старые снимки (формат 1, от старого бота и до перехода на схему из schema.ts) — та же раскладка таблиц
 * и колонок плюс alembic_version; restore понимает оба формата.
 *
 * Восстановление: `pnpm bot:restore <файл.db.gz>` (scripts/restore.ts, docs/deploy.md).
 */
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { BOT_NAME } from "@shelby/core";
import type { Storage, StoredObject } from "@shelby/core/storage";
import {
  LATEST_MIGRATION,
  nowIso,
  SNAPSHOT_FORMAT,
  SNAPSHOT_META_TABLE,
  SNAPSHOT_TABLES,
  snapshotDdl,
} from "@shelby/db";
import Sqlite from "better-sqlite3";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

export const PREFIX = "backups/";
const BATCH = 500;
const MSK_OFFSET_MS = 3 * 3600 * 1000;

export interface BackupResult {
  key: string;
  /** Байт в бакете (сжатый файл). */
  size: number;
  /** Байт снимка до сжатия. */
  rawSize: number;
  /** Сколько старых копий удалено ротацией. */
  deleted: number;
}

/** backups/shelby-2026-11-18_05-00-00.db.gz: по ключу копии сортируются по времени. */
export function backupKey(now: Date): string {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS).toISOString();
  const stamp = `${msk.slice(0, 10)}_${msk.slice(11, 19).replaceAll(":", "-")}`;
  return `${PREFIX}${BOT_NAME.toLowerCase()}-${stamp}.db.gz`;
}

const quoteMy = (name: string) => `\`${name.replaceAll("`", "``")}\``;
const quoteLite = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Значение из MySQL для SQLite: целые колонки (Discord ID приходят строкой) — BigInt без потери точности. */
function toSqlite(value: unknown, integer: boolean): unknown {
  if (value === null || value === undefined) return null;
  if (integer && typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  return value;
}

/** Согласованный снимок базы бота (MySQL) в файл SQLite dest. */
export async function snapshot(pool: Pool, dest: string, now: Date = new Date()): Promise<void> {
  const target = new Sqlite(dest);
  const connection = await pool.getConnection();
  try {
    target.exec(
      `CREATE TABLE ${quoteLite(SNAPSHOT_META_TABLE)} ("key" TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    );
    const meta = target.prepare(`INSERT INTO ${quoteLite(SNAPSHOT_META_TABLE)} ("key", value) VALUES (?, ?)`);
    meta.run("format", String(SNAPSHOT_FORMAT));
    meta.run("schema", LATEST_MIGRATION);
    meta.run("created_at", nowIso(now));
    for (const table of SNAPSHOT_TABLES) target.exec(snapshotDdl(table));

    // Таблиц, которых в базе нет, считаем пустыми.
    const [existingRows] = await connection.query<RowDataPacket[]>(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    const existing = new Set(existingRows.map((r) => String(r.name)));

    await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    target.exec("BEGIN");
    for (const table of SNAPSHOT_TABLES) {
      if (!existing.has(table.name)) continue;
      const columns = table.columns.map((c) => c.name);
      const integer = new Map(table.columns.map((c) => [c.name, c.type === "INTEGER"]));
      const order = (table.primaryKey.length > 0 ? table.primaryKey : columns).map(quoteMy).join(", ");
      const insert = target.prepare(
        `INSERT INTO ${quoteLite(table.name)} (${columns.map(quoteLite).join(", ")}) ` +
          `VALUES (${columns.map(() => "?").join(", ")})`,
      );
      for (let offset = 0; ; offset += BATCH) {
        const [rows] = await connection.query<RowDataPacket[]>(
          `SELECT ${columns.map(quoteMy).join(", ")} FROM ${quoteMy(table.name)} ` +
            `ORDER BY ${order} LIMIT ${BATCH} OFFSET ${offset}`,
        );
        for (const row of rows) insert.run(columns.map((c) => toSqlite(row[c], integer.get(c) ?? false)));
        if (rows.length < BATCH) break;
      }
    }
    target.exec("COMMIT");
  } finally {
    try {
      await connection.query("ROLLBACK");
    } catch {
      // соединение уже закрыто
    }
    connection.release();
    target.close();
  }
}

/** Копии в бакете от старой к новой. */
export async function listBackups(storage: Pick<Storage, "list">): Promise<StoredObject[]> {
  return (await storage.list(PREFIX)).filter((item) => item.key.endsWith(".db.gz"));
}

/** Снимок → gzip → бакет, затем удаляет копии сверх keep последних. */
export async function createBackup(
  pool: Pool,
  storage: Pick<Storage, "upload" | "delete" | "list">,
  keep: number,
  now: Date = new Date(),
): Promise<BackupResult> {
  const key = backupKey(now);
  const dir = mkdtempSync(join(tmpdir(), "shelby-backup-"));
  let data: Buffer;
  let rawSize: number;
  try {
    const raw = join(dir, "backup.db");
    await snapshot(pool, raw, now);
    data = gzipSync(readFileSync(raw), { level: 6 });
    rawSize = statSync(raw).size;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await storage.upload(key, data, "application/gzip");

  let deleted = 0;
  const backups = await listBackups(storage);
  for (const old of backups.slice(0, Math.max(backups.length - Math.max(keep, 1), 0))) {
    await storage.delete(old.key);
    deleted++;
  }
  return { key, size: data.length, rawSize, deleted };
}

// ---------------- Восстановление ----------------

export interface SnapshotInfo {
  /** 1 — снимок старого бота (схема Alembic), 2 — снимок по schema.ts. */
  format: number;
  /** Ревизия схемы: тег миграции Drizzle (формат 2) или ревизия Alembic (формат 1). */
  schema: string | null;
  createdAt: string | null;
  /** Таблица → строк в снимке. */
  rows: Map<string, number>;
}

/** Таблицы снимка, которые не переносятся в базу. */
const SNAPSHOT_SERVICE_TABLES = new Set([SNAPSHOT_META_TABLE, "alembic_version"]);

function snapshotTables(source: Sqlite.Database): string[] {
  return (
    source
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .pluck()
      .all() as string[]
  ).filter((name) => !SNAPSHOT_SERVICE_TABLES.has(name));
}

/** Что лежит в файле снимка (распакованном). */
export function readSnapshotInfo(file: string): SnapshotInfo {
  const source = new Sqlite(file, { readonly: true, fileMustExist: true });
  try {
    const names = new Set(
      source.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all(),
    );
    let info: Omit<SnapshotInfo, "rows">;
    if (names.has(SNAPSHOT_META_TABLE)) {
      const meta = new Map(
        (
          source.prepare(`SELECT "key", value FROM ${quoteLite(SNAPSHOT_META_TABLE)}`).all() as {
            key: string;
            value: string;
          }[]
        ).map((r) => [r.key, r.value]),
      );
      info = {
        format: Number(meta.get("format")),
        schema: meta.get("schema") ?? null,
        createdAt: meta.get("created_at") ?? null,
      };
    } else if (names.has("alembic_version")) {
      const revision = source.prepare("SELECT version_num FROM alembic_version").pluck().get() as
        string | undefined;
      info = { format: 1, schema: revision ?? null, createdAt: null };
    } else {
      throw new Error("Это не снимок бэкапа Shelby: нет ни таблицы _backup, ни alembic_version");
    }
    const rows = new Map<string, number>();
    for (const name of snapshotTables(source)) {
      rows.set(
        name,
        Number(
          source
            .prepare(`SELECT COUNT(*) FROM ${quoteLite(name)}`)
            .pluck()
            .get(),
        ),
      );
    }
    return { ...info, rows };
  } finally {
    source.close();
  }
}

export interface RestoreResult {
  /** Таблица → перенесено строк. */
  restored: Map<string, number>;
  /** Таблицы снимка, которых нет в schema.ts: не перенесены. */
  skippedTables: string[];
  /** Колонки снимка, которых нет в schema.ts: не перенесены. */
  skippedColumns: string[];
}

/** Значение из SQLite для MySQL: BigInt (Discord ID) — строкой, без потери точности. */
/** Значение из SQLite для MySQL: BigInt — строкой, DATETIME (ISO-строка UTC в снимке) — датой. */
function toMysql(value: unknown, datetime = false): unknown {
  if (typeof value === "bigint") return value.toString();
  if (datetime && typeof value === "string") return new Date(value);
  return value;
}

async function firstNonEmpty(connection: PoolConnection): Promise<string | null> {
  for (const table of SNAPSHOT_TABLES) {
    const [rows] = await connection.query<RowDataPacket[]>(`SELECT 1 FROM ${quoteMy(table.name)} LIMIT 1`);
    if (rows.length > 0) return table.name;
  }
  return null;
}

/**
 * Переносит строки снимка (распакованного файла SQLite) в базу, где уже есть схема (applyMigrations).
 * Всё одной транзакцией: при ошибке база остаётся как была. Если в базе есть данные, без replace — ошибка,
 * с replace — все таблицы schema.ts очищаются и заполняются из снимка.
 * Колонки берутся по пересечению снимка и schema.ts: колонки, которых нет в снимке, получают значение по умолчанию.
 */
export async function restore(pool: Pool, file: string, { replace = false } = {}): Promise<RestoreResult> {
  const source = new Sqlite(file, { readonly: true, fileMustExist: true });
  source.defaultSafeIntegers(true);
  const connection = await pool.getConnection();
  const result: RestoreResult = { restored: new Map(), skippedTables: [], skippedColumns: [] };
  try {
    const present = new Set(snapshotTables(source));
    const known = new Set(SNAPSHOT_TABLES.map((t) => t.name));
    result.skippedTables = [...present].filter((name) => !known.has(name)).sort();

    await connection.query("SET FOREIGN_KEY_CHECKS = 0");
    await connection.beginTransaction();
    const busy = await firstNonEmpty(connection);
    if (busy && !replace) {
      throw new Error(
        `В базе уже есть данные (например, в ${busy}). Чтобы заменить их снимком, запусти с --replace.`,
      );
    }
    if (busy) {
      for (const table of [...SNAPSHOT_TABLES].reverse()) {
        await connection.query(`DELETE FROM ${quoteMy(table.name)}`);
      }
    }

    for (const table of SNAPSHOT_TABLES) {
      if (!present.has(table.name)) continue;
      const sourceColumns = new Set(
        (source.prepare(`PRAGMA table_info(${quoteLite(table.name)})`).all() as { name: string }[]).map(
          (c) => c.name,
        ),
      );
      const columns = table.columns.map((c) => c.name).filter((name) => sourceColumns.has(name));
      for (const name of sourceColumns) {
        if (!table.columns.some((c) => c.name === name)) result.skippedColumns.push(`${table.name}.${name}`);
      }
      const isDatetime = columns.map((name) => table.columns.find((c) => c.name === name)?.datetime === true);
      const insert = `INSERT INTO ${quoteMy(table.name)} (${columns.map(quoteMy).join(", ")}) VALUES ?`;
      let batch: unknown[][] = [];
      let count = 0;
      for (const row of source
        .prepare(`SELECT ${columns.map(quoteLite).join(", ")} FROM ${quoteLite(table.name)}`)
        .raw()
        .iterate() as Iterable<unknown[]>) {
        batch.push(row.map((v, i) => toMysql(v, isDatetime[i])));
        if (batch.length >= BATCH) {
          await connection.query(insert, [batch]);
          count += batch.length;
          batch = [];
        }
      }
      if (batch.length > 0) {
        await connection.query(insert, [batch]);
        count += batch.length;
      }
      result.restored.set(table.name, count);
    }
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    throw error;
  } finally {
    await connection.query("SET FOREIGN_KEY_CHECKS = 1").catch(() => undefined);
    connection.release();
    source.close();
  }
}
