import { readMigrationFiles } from "drizzle-orm/migrator";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import journal from "../drizzle/meta/_journal.json";
import { LATEST_MIGRATION, MIGRATIONS_FOLDER } from "./migrations";

const statements = (tag: string) =>
  readFileSync(`${MIGRATIONS_FOLDER}/${tag}.sql`, "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^\s*(--[^\n]*\n)*/, "").trim())
    .filter(Boolean);

describe("миграции Drizzle", () => {
  it("журнал читается, последняя миграция — LATEST_MIGRATION", () => {
    const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
    expect(migrations).toHaveLength(journal.entries.length);
    expect(journal.entries[0]!.tag).toBe("0000_baseline");
    expect(LATEST_MIGRATION).toBe(journal.entries.at(-1)!.tag);
    // migrate() из drizzle-orm сравнивает только время: оно должно расти.
    const times = journal.entries.map((e) => e.when);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it("каждая новая таблица — InnoDB и utf8mb4_unicode_ci, как в базе старого бота", () => {
    for (const { tag } of journal.entries) {
      for (const statement of statements(tag).filter((s) => s.startsWith("CREATE TABLE"))) {
        expect(statement, `${tag}: ${statement.slice(0, 40)}`).toMatch(
          /\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;?$/,
        );
      }
    }
  });

  it("baseline: 31 таблица, индексы создаются раньше внешних ключей", () => {
    const all = statements("0000_baseline");
    expect(all.filter((s) => s.startsWith("CREATE TABLE"))).toHaveLength(31);
    const firstFk = all.findIndex((s) => s.includes("FOREIGN KEY"));
    const lastIndex = all.findLastIndex((s) => s.startsWith("CREATE INDEX"));
    expect(firstFk).toBeGreaterThan(lastIndex);
  });
});
