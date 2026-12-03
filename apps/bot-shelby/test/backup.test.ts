/** Бэкап: имя копии, снимок SQLite по schema.ts, ротация, восстановление (в том числе старых снимков). */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { LATEST_MIGRATION, SNAPSHOT_FORMAT, SNAPSHOT_TABLES } from "@shelby/db";
import Sqlite from "better-sqlite3";
import type { Pool } from "mysql2/promise";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { backupKey, createBackup, readSnapshotInfo, restore, snapshot } from "../src/shared/backup";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);

const BIG = "1488650733023789227";
const BIG2 = "798548965258952765";

/**
 * MySQL-заглушка: таблицы → строки (как их отдаёт mysql2: BIGINT строкой). Понимает запросы снимка
 * (SELECT … ORDER BY … LIMIT … OFFSET) и восстановления (SELECT 1, DELETE, INSERT … VALUES ?).
 */
function fakePool(tables: Record<string, Record<string, unknown>[]>) {
  const queries: string[] = [];
  const inserted: Record<string, unknown[][]> = {};
  const state = { committed: false, rolledBack: false };
  const connection = {
    query: async (text: string, values?: unknown[]) => {
      queries.push(text);
      if (text.includes("information_schema")) return [Object.keys(tables).map((name) => ({ name }))];
      let match = /FROM `([^`]+)` ORDER BY .* LIMIT (\d+) OFFSET (\d+)/.exec(text);
      if (match) {
        const rows = tables[match[1]!] ?? [];
        return [rows.slice(Number(match[3]), Number(match[3]) + Number(match[2]))];
      }
      match = /^SELECT 1 FROM `([^`]+)` LIMIT 1$/.exec(text);
      if (match) return [(tables[match[1]!] ?? []).slice(0, 1)];
      match = /^DELETE FROM `([^`]+)`$/.exec(text);
      if (match) {
        tables[match[1]!] = [];
        return [{}];
      }
      match = /^INSERT INTO `([^`]+)`/.exec(text);
      if (match) {
        (inserted[match[1]!] ??= []).push(...(values![0] as unknown[][]));
        return [{}];
      }
      return [[]];
    },
    beginTransaction: async () => undefined,
    commit: async () => void (state.committed = true),
    rollback: async () => void (state.rolledBack = true),
    release: () => undefined,
  };
  return { pool: { getConnection: async () => connection } as unknown as Pool, queries, inserted, state };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "shelby-test-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const logs = Array.from({ length: 1203 }, (_, i) => ({
  id: i + 1,
  category: "errors",
  action: "event_error",
  user_id: BIG,
  actor_id: null,
  target_id: null,
  message: `ошибка ${i}`,
  metadata: null,
  jump_link: null,
  created_at: "2026-12-02T10:00:00.000000+03:00",
}));

describe("бэкап базы", () => {
  it.each(fixtures.backup_keys)("имя копии на $at", ({ at, key }) => {
    expect(backupKey(new Date(at))).toBe(key);
  });

  it("снимок: все таблицы schema.ts, служебная _backup, большие ID, счётчики автоинкремента", async () => {
    const { pool, queries } = fakePool({
      settings: [{ key: "birthday_time", value: '"10:00"', updated_at: null, updated_by: BIG2 }],
      logs,
      warnings: [],
    });
    const dest = join(dir, "snap.db");
    await snapshot(pool, dest, new Date("2026-12-03T02:00:00Z"));

    expect(queries[1]).toBe("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    const db = new Sqlite(dest, { readonly: true });
    try {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .pluck()
        .all();
      expect(new Set(tables)).toEqual(new Set(["_backup", ...SNAPSHOT_TABLES.map((t) => t.name)]));
      expect(db.prepare('SELECT "key", value FROM _backup ORDER BY "key"').raw().all()).toEqual([
        ["created_at", "2026-12-03T05:00:00.000000+03:00"],
        ["format", String(SNAPSHOT_FORMAT)],
        ["schema", LATEST_MIGRATION],
      ]);
      expect(db.prepare("SELECT key, value FROM settings").all()).toEqual([
        { key: "birthday_time", value: '"10:00"' },
      ]);
      expect(db.prepare("SELECT updated_by FROM settings").safeIntegers().pluck().get()).toBe(BigInt(BIG2));
      expect(db.prepare("SELECT COUNT(*) FROM logs").pluck().get()).toBe(1203);
      expect(db.prepare("SELECT user_id FROM logs WHERE id = 1203").safeIntegers().pluck().get()).toBe(
        BigInt(BIG),
      );
      expect(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'logs'").pluck().get()).toBe(1203);
    } finally {
      db.close();
    }
    const info = readSnapshotInfo(dest);
    expect(info).toMatchObject({ format: SNAPSHOT_FORMAT, schema: LATEST_MIGRATION });
    expect(info.rows.get("logs")).toBe(1203);
    expect(info.rows.has("_backup")).toBe(false);
  });

  it("загрузка gzip и ротация: остаются keep последних", async () => {
    const files = new Map<string, Uint8Array>();
    const storage = {
      upload: async (key: string, data: Uint8Array) => void files.set(key, data),
      delete: async (key: string) => void files.delete(key),
      list: async (prefix: string) =>
        [...files.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([key, data]) => ({ key, size: data.length, modified: new Date() })),
    };
    files.set("backups/notes.txt", new Uint8Array());
    const { pool } = fakePool({ settings: [] });
    let last;
    for (let day = 1; day <= 4; day++) {
      last = await createBackup(pool, storage, 2, new Date(`2026-11-0${day}T05:00:00+03:00`));
    }
    expect([...files.keys()].sort()).toEqual([
      "backups/notes.txt",
      "backups/shelby-2026-11-03_05-00-00.db.gz",
      "backups/shelby-2026-11-04_05-00-00.db.gz",
    ]);
    expect(last!.deleted).toBe(1);
    const raw = gunzipSync(files.get(last!.key)!);
    expect(raw.subarray(0, 15).toString()).toBe("SQLite format 3");
    expect(last!.rawSize).toBe(raw.length);
  });

  it("восстановление: строки снимка в пустую базу, большие ID строкой, одной транзакцией", async () => {
    const source = fakePool({
      settings: [{ key: "family_role_id", value: BIG, updated_at: null, updated_by: BIG2 }],
      logs: logs.slice(0, 3),
    });
    const file = join(dir, "snap.db");
    await snapshot(source.pool, file);

    const target = fakePool({});
    const result = await restore(target.pool, file);
    expect(target.state).toEqual({ committed: true, rolledBack: false });
    expect(target.queries[0]).toBe("SET FOREIGN_KEY_CHECKS = 0");
    expect(target.queries.at(-1)).toBe("SET FOREIGN_KEY_CHECKS = 1");
    expect(target.inserted.settings).toEqual([["family_role_id", BIG, null, BIG2]]);
    expect(target.inserted.logs).toHaveLength(3);
    expect(target.inserted.logs![0]![0]).toBe("1");
    expect(result.restored.get("logs")).toBe(3);
    expect(result.restored.get("warnings")).toBe(0);
    expect(result.skippedTables).toEqual([]);
  });

  it("восстановление в непустую базу: без replace — ошибка и откат, с replace — замена", async () => {
    const file = join(dir, "snap.db");
    await snapshot(fakePool({ settings: [] }).pool, file);

    const busy = fakePool({ users: [{ discord_id: BIG }] });
    await expect(restore(busy.pool, file)).rejects.toThrow(/--replace/);
    expect(busy.state).toEqual({ committed: false, rolledBack: true });

    const replaced = fakePool({ users: [{ discord_id: BIG }] });
    await restore(replaced.pool, file, { replace: true });
    expect(replaced.queries).toContain("DELETE FROM `users`");
    expect(replaced.state.committed).toBe(true);
  });

  it("старый снимок (формат 1, alembic_version): переносятся известные таблицы и колонки", async () => {
    const file = join(dir, "old.db");
    const old = new Sqlite(file);
    old.exec(`
      CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY);
      INSERT INTO alembic_version VALUES ('0013_transport');
      CREATE TABLE settings ("key" TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT, updated_by INTEGER, legacy TEXT);
      INSERT INTO settings VALUES ('owner_id', '1', NULL, ${BIG}, 'x');
      CREATE TABLE removed_table (id INTEGER);
    `);
    old.close();

    const info = readSnapshotInfo(file);
    expect(info).toMatchObject({ format: 1, schema: "0013_transport", createdAt: null });
    expect([...info.rows.keys()].sort()).toEqual(["removed_table", "settings"]);

    const target = fakePool({});
    const result = await restore(target.pool, file);
    expect(target.inserted.settings).toEqual([["owner_id", "1", null, BIG]]);
    expect(result.skippedTables).toEqual(["removed_table"]);
    expect(result.skippedColumns).toEqual(["settings.legacy"]);
  });
});
