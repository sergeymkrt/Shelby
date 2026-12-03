/**
 * Бэкап и восстановление на настоящем MySQL: снимок → восстановление даёт те же строки.
 * Запускается, только если задан TEST_DATABASE_URL (в CI — всегда). Работает в отдельной базе
 * <база>_backup_test (создаёт её сама), чтобы не мешать тестам репозиториев @shelby/db.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMigrations, createDatabase, type Database, SNAPSHOT_TABLES } from "@shelby/db";
import type { RowDataPacket } from "mysql2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { restore, snapshot } from "../src/shared/backup";

const base = process.env.TEST_DATABASE_URL;
const BIG = "1488650733023789227";

describe.skipIf(!base)("бэкап на MySQL", () => {
  let database: Database;
  let dir: string;

  const dump = async () => {
    const result: Record<string, unknown[]> = {};
    for (const table of SNAPSHOT_TABLES) {
      const order = (table.primaryKey.length > 0 ? table.primaryKey : table.columns.map((c) => c.name))
        .map((c) => `\`${c}\``)
        .join(", ");
      const [rows] = await database.pool.query<RowDataPacket[]>(
        `SELECT * FROM \`${table.name}\` ORDER BY ${order}`,
      );
      if (rows.length > 0) result[table.name] = rows;
    }
    return result;
  };

  beforeAll(async () => {
    const url = new URL(base!.replace(/^(mysql|mariadb)\+\w+:\/\//, "mysql://"));
    const name = `${url.pathname.slice(1) || "shelby"}_backup_test`;
    url.pathname = "/";
    const server = createDatabase(url.toString());
    await server.waitReady({ attempts: 3 });
    await server.pool.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await server.pool.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await server.close();
    url.pathname = `/${name}`;
    database = createDatabase(url.toString());
    await applyMigrations(database, { log: { info: () => {} } });
    dir = mkdtempSync(join(tmpdir(), "shelby-test-"));
  });
  afterAll(async () => {
    await database?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("снимок → восстановление с --replace возвращает те же строки, счётчики продолжаются", async () => {
    const q = (text: string, values?: unknown[]) => database.pool.query(text, values);
    await q("INSERT INTO settings (`key`, value, updated_by) VALUES ('family_role_id', ?, ?)", [BIG, BIG]);
    await q(
      "INSERT INTO users (discord_id, username, points, status, created_at, updated_at) VALUES (?, 'atario', 10, 'active', 'x', 'x')",
      [BIG],
    );
    await q("INSERT INTO contract_categories (name, created_at) VALUES ('Склад', 'x')");
    await q(
      "INSERT INTO contract_options (category_id, name, price, alt_unit_factor, created_at) VALUES (1, 'Ящик', 500, 1.5, 'x')",
    );
    for (let i = 0; i < 3; i++) {
      await q(
        "INSERT INTO logs (category, action, user_id, message, created_at) VALUES ('errors', 'e', ?, ?, 'x')",
        [BIG, `ошибка ${i}`],
      );
    }
    const before = await dump();

    const file = join(dir, "snap.db");
    await snapshot(database.pool, file);
    await q("DELETE FROM logs WHERE id = 2");
    await q("UPDATE users SET points = 99");

    await expect(restore(database.pool, file)).rejects.toThrow(/--replace/);
    await restore(database.pool, file, { replace: true });
    expect(await dump()).toEqual(before);

    await q("INSERT INTO logs (category, action, message, created_at) VALUES ('errors', 'e', 'новая', 'x')");
    const [[last]] = await database.pool.query<RowDataPacket[]>("SELECT MAX(id) AS id FROM logs");
    expect(Number(last!.id)).toBe(4);
  });
});
