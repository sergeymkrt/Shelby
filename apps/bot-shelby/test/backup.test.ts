/** Бэкап: имя копии как у старого бота, снимок в SQLite по схеме Alembic, ротация. */
import { mkdtempSync, rmSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { SQLITE_DDL, SQLITE_REVISION } from "@shelby/db";
import Sqlite from "better-sqlite3";
import type { Pool } from "mysql2/promise";
import { afterEach, describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { backupKey, createBackup, snapshot } from "../src/shared/backup";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);

/** MySQL-заглушка: таблицы → строки (как их отдаёт mysql2: BIGINT строкой). */
function fakePool(tables: Record<string, Record<string, unknown>[]>) {
  const queries: string[] = [];
  const connection = {
    query: async (text: string) => {
      queries.push(text);
      if (text.includes("information_schema")) return [Object.keys(tables).map((name) => ({ name }))];
      const match = /FROM `([^`]+)` ORDER BY .* LIMIT (\d+) OFFSET (\d+)/.exec(text);
      if (match) {
        const rows = tables[match[1]!] ?? [];
        return [rows.slice(Number(match[3]), Number(match[3]) + Number(match[2]))];
      }
      return [[]];
    },
    release: () => undefined,
  };
  return { pool: { getConnection: async () => connection } as unknown as Pool, queries };
}

let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe("бэкап базы", () => {
  it.each(fixtures.backup_keys)("имя копии на $at", ({ at, key }) => {
    expect(backupKey(new Date(at))).toBe(key);
  });

  it("снимок: схема старого бота, строки, большие ID, счётчики, alembic_version", async () => {
    dir = mkdtempSync(join(tmpdir(), "shelby-test-"));
    const logs = Array.from({ length: 1203 }, (_, i) => ({
      id: i + 1,
      category: "errors",
      action: "event_error",
      user_id: "1488650733023789227",
      actor_id: null,
      target_id: null,
      message: `ошибка ${i}`,
      metadata: null,
      jump_link: null,
      created_at: "2026-12-02T10:00:00.000000+03:00",
    }));
    const { pool, queries } = fakePool({
      settings: [
        { key: "birthday_time", value: '"10:00"', updated_at: null, updated_by: "798548965258952765" },
      ],
      logs,
      warnings: [],
    });
    const dest = join(dir, "snap.db");
    await snapshot(pool, dest);

    expect(queries[1]).toBe("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    const db = new Sqlite(dest, { readonly: true });
    try {
      const ddl = (
        db
          .prepare(
            "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
          )
          .all() as { sql: string }[]
      ).map((r) => r.sql);
      expect(ddl).toEqual([...SQLITE_DDL]);
      expect(db.prepare("SELECT version_num FROM alembic_version").pluck().all()).toEqual([SQLITE_REVISION]);
      expect(db.prepare("SELECT key, value FROM settings").all()).toEqual([
        { key: "birthday_time", value: '"10:00"' },
      ]);
      expect(db.prepare("SELECT updated_by FROM settings").safeIntegers().pluck().get()).toBe(
        798548965258952765n,
      );
      expect(db.prepare("SELECT COUNT(*) FROM logs").pluck().get()).toBe(1203);
      expect(db.prepare("SELECT user_id FROM logs WHERE id = 1203").safeIntegers().pluck().get()).toBe(
        1488650733023789227n,
      );
      const seq = Object.fromEntries(
        (db.prepare("SELECT name, seq FROM sqlite_sequence").all() as { name: string; seq: number }[]).map(
          (r) => [r.name, r.seq],
        ),
      );
      expect(seq.logs).toBe(1203);
      expect(seq.warnings).toBe(0); // пустая таблица: счётчик тоже есть
    } finally {
      db.close();
    }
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
});
