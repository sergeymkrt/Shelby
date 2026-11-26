import { describe, expect, it } from "vitest";
import { parseDatabaseUrl, redactDatabaseUrl } from "./url";

describe("parseDatabaseUrl", () => {
  it("адрес Railway", () => {
    expect(parseDatabaseUrl("mysql://root:p%40ss@mysql.railway.internal:3306/railway")).toMatchObject({
      host: "mysql.railway.internal",
      port: 3306,
      user: "root",
      password: "p@ss",
      database: "railway",
      charset: "UTF8MB4",
    });
  });

  it("SQLAlchemy-адрес старого бота с драйвером", () => {
    expect(parseDatabaseUrl("mysql+aiomysql://bot:x@localhost/medicine?charset=utf8mb4")).toMatchObject({
      host: "localhost",
      port: 3306,
      database: "medicine",
    });
  });

  it("SQLite и другие базы — ошибка", () => {
    expect(() => parseDatabaseUrl("medicine_bot.db")).toThrow(/SQLite/);
    expect(() => parseDatabaseUrl("postgresql://h/db")).toThrow(/MySQL/);
  });

  it("адрес для логов без пароля", () => {
    expect(redactDatabaseUrl(parseDatabaseUrl("mysql://root:secret@h:3307/db"))).toBe(
      "mysql://root:***@h:3307/db",
    );
  });
});
