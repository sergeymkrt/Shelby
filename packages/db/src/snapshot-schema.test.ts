import { describe, expect, it } from "vitest";
import { SNAPSHOT_TABLES, snapshotDdl } from "./snapshot-schema";

const table = (name: string) => SNAPSHOT_TABLES.find((t) => t.name === name)!;

describe("схема снимка бэкапа из schema.ts", () => {
  it("все 31 таблица, родители раньше дочерних", () => {
    const names = SNAPSHOT_TABLES.map((t) => t.name);
    expect(names).toHaveLength(31);
    const before = (a: string, b: string) => expect(names.indexOf(a)).toBeLessThan(names.indexOf(b));
    before("contract_categories", "contract_options");
    before("contract_options", "contract_reports");
    before("contract_payouts", "contract_reports");
    before("games", "game_events");
    before("game_events", "game_participants");
    before("suggestions", "suggestion_votes");
  });

  it("типы: Discord ID и целые — INTEGER, текст и VARCHAR — TEXT", () => {
    const settings = table("settings");
    expect(settings.columns).toEqual([
      { name: "key", type: "TEXT", notNull: true },
      { name: "value", type: "TEXT", notNull: true },
      { name: "updated_at", type: "TEXT", notNull: false },
      { name: "updated_by", type: "INTEGER", notNull: false },
    ]);
    expect(settings).toMatchObject({ primaryKey: ["key"], autoincrement: false });
    expect(table("logs")).toMatchObject({ primaryKey: ["id"], autoincrement: true });
  });

  it("DDL", () => {
    expect(snapshotDdl(table("settings"))).toBe(
      'CREATE TABLE "settings" (\n  "key" TEXT NOT NULL,\n  "value" TEXT NOT NULL,\n  "updated_at" TEXT,\n  "updated_by" INTEGER,\n  PRIMARY KEY ("key")\n)',
    );
    expect(snapshotDdl(table("logs"))).toMatch(
      /^CREATE TABLE "logs" \(\n {2}"id" INTEGER PRIMARY KEY AUTOINCREMENT,/,
    );
  });
});
