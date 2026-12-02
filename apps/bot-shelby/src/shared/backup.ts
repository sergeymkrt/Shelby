/**
 * Бэкап базы в S3-бакет: снимок в файл SQLite, gzip, загрузка, ротация старых копий (utils/backup.py).
 *
 * Снимок — файл SQLite с той же схемой, что создают миграции старого бота (включая alembic_version):
 * таблицы создаются по SQLITE_DDL, строки переносятся из MySQL в порядке зависимостей, счётчики
 * автоинкремента — в sqlite_sequence (как database.transfer.copy_data). Чтение из MySQL — одной
 * транзакцией с согласованным снимком.
 *
 * Восстановление: скачать файл, распаковать (gzip -d) и перенести в базу:
 * python -m database.transfer backup.db "mysql+aiomysql://..." (в старом боте).
 */
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { BOT_NAME } from "@shelby/core";
import type { Storage, StoredObject } from "@shelby/core/storage";
import { SQLITE_DDL, SQLITE_REVISION, SQLITE_TABLES } from "@shelby/db";
import Sqlite from "better-sqlite3";
import type { Pool, RowDataPacket } from "mysql2/promise";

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
export async function snapshot(pool: Pool, dest: string): Promise<void> {
  const target = new Sqlite(dest);
  const connection = await pool.getConnection();
  try {
    target.pragma("foreign_keys = OFF");
    for (const ddl of SQLITE_DDL) target.exec(ddl);
    target.prepare("INSERT INTO alembic_version (version_num) VALUES (?)").run(SQLITE_REVISION);

    // Таблиц, которых в источнике ещё нет, считаем пустыми (как copy_data).
    const [existingRows] = await connection.query<RowDataPacket[]>(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    const existing = new Set(existingRows.map((r) => String(r.name)));

    await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    target.exec("BEGIN");
    for (const table of SQLITE_TABLES) {
      if (!existing.has(table.name)) continue;
      const info = target.prepare(`PRAGMA table_info(${quoteLite(table.name)})`).all() as {
        name: string;
        type: string;
        pk: number;
      }[];
      const integer = new Map(info.map((c) => [c.name, /INT/i.test(c.type)]));
      const pk = info
        .filter((c) => c.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((c) => c.name);
      const order = (pk.length > 0 ? pk : table.columns).map(quoteMy).join(", ");
      const columns = table.columns;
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

    // Счётчики автоинкремента: новые записи продолжат ту же нумерацию.
    for (const table of SQLITE_TABLES) {
      if (!table.autoincrement) continue;
      const maxId = Number(
        (target.prepare(`SELECT MAX(id) AS m FROM ${quoteLite(table.name)}`).get() as { m: number | null })
          .m ?? 0,
      );
      const updated = target
        .prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = ?")
        .run(maxId, table.name);
      if (updated.changes === 0) {
        target.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)").run(table.name, maxId);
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
    await snapshot(pool, raw);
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
