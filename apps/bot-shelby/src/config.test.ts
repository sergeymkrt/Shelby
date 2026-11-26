import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

describe("loadConfig", () => {
  it("пустые переменные считаются незаданными", () => {
    const config = loadConfig({ SERVER_ID: "  ", OWNER_ID: "", DATABASE_URL: "" });
    expect(config.serverId).toBe("1488650733023789227");
    expect(config.ownerId).toBe("798548965258952765");
    expect(config.databaseUrl).toBe("medicine_bot.db");
    expect(config.backupKeep).toBe(14);
    expect(config.botToken).toBeUndefined();
  });

  it("ID остаётся строкой без потери точности", () => {
    expect(loadConfig({ SERVER_ID: "1488650733023789227" }).serverId).toBe("1488650733023789227");
  });

  it("DATABASE_URL важнее DB_PATH", () => {
    expect(loadConfig({ DB_PATH: "x.db", DATABASE_URL: "mysql://h/db" }).databaseUrl).toBe("mysql://h/db");
    expect(loadConfig({ DB_PATH: "x.db" }).databaseUrl).toBe("x.db");
  });

  it("нечисловой ID — ошибка", () => {
    expect(() => loadConfig({ SERVER_ID: "abc" })).toThrow(/SERVER_ID/);
  });
});
