import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/mysql2";
import { nowIso, upsertSet } from "./helpers";
import { settings, suggestionVotes } from "./schema";

const db = drizzle.mock();

describe("nowIso", () => {
  it("московское время в формате Python isoformat()", () => {
    expect(nowIso(new Date("2026-11-27T09:34:56.789Z"))).toBe("2026-11-27T12:34:56.789000+03:00");
  });

  it("переход через полночь по Москве", () => {
    expect(nowIso(new Date("2026-12-31T21:00:00.000Z"))).toBe("2027-01-01T00:00:00.000000+03:00");
  });

  it("текущее время парсится обратно", () => {
    const value = nowIso();
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+03:00$/);
    expect(Math.abs(Date.parse(value) - Date.now())).toBeLessThan(5000);
  });
});

describe("upsertSet", () => {
  it("обновляет указанные колонки через VALUES()", () => {
    const query = db
      .insert(settings)
      .values({ key: "k", value: "1", updatedAt: "t" })
      .onDuplicateKeyUpdate(upsertSet(settings, ["value", "updatedAt"]))
      .toSQL();
    expect(query.sql).toContain(
      "on duplicate key update `value` = values(`value`), `updated_at` = values(`updated_at`)",
    );
  });

  it("без колонок — «ничего не делать»: ключ присваивается сам себе", () => {
    const query = db
      .insert(settings)
      .values({ key: "k", value: "1" })
      .onDuplicateKeyUpdate(upsertSet(settings))
      .toSQL();
    expect(query.sql).toContain("on duplicate key update `key` = values(`key`)");
  });

  it("составной ключ: первая колонка", () => {
    const query = db
      .insert(suggestionVotes)
      .values({ suggestionId: 1, userId: "1", vote: 1, createdAt: "t" })
      .onDuplicateKeyUpdate(upsertSet(suggestionVotes))
      .toSQL();
    expect(query.sql).toContain("on duplicate key update `suggestion_id` = values(`suggestion_id`)");
  });
});
