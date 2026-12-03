import { describe, expect, it } from "vitest";
import { emsDisplayName, parseEmsNick } from "../src/site";

describe("parseEmsNick", () => {
  it("ник по формату", () => {
    expect(parseEmsNick("PM | Томас Шелби | 104233")).toEqual({
      prefix: "PM",
      firstName: "Томас",
      lastName: "Шелби",
      staticId: "104233",
      issues: [],
    });
  });

  it("пробелы вокруг частей не важны", () => {
    expect(parseEmsNick("  HAD|Ада  Торн|  77 ")).toMatchObject({
      prefix: "HAD",
      firstName: "Ада",
      lastName: "Торн",
      staticId: "77",
      issues: [],
    });
  });

  it("префикс любой: у старшего состава он не отдел", () => {
    expect(parseEmsNick("CD | Артур Шелби | 1")).toMatchObject({ prefix: "CD", issues: [] });
  });

  it("фамилия из нескольких слов", () => {
    expect(parseEmsNick("DI | Анна Мария де Сильва | 5")).toMatchObject({
      firstName: "Анна",
      lastName: "Мария де Сильва",
      issues: [],
    });
  });

  it("нет Static", () => {
    expect(parseEmsNick("PM | Томас Шелби")).toMatchObject({
      prefix: "PM",
      firstName: "Томас",
      lastName: "Шелби",
      staticId: null,
      issues: ["no-static"],
    });
  });

  it("Static не из цифр — не Static", () => {
    expect(parseEmsNick("PM | Томас Шелби | 10A")).toMatchObject({
      prefix: "PM",
      staticId: null,
      issues: ["no-static", "extra-parts"],
    });
  });

  it("нет префикса: имя и Static", () => {
    expect(parseEmsNick("Томас Шелби | 104233")).toMatchObject({
      prefix: null,
      firstName: "Томас",
      lastName: "Шелби",
      staticId: "104233",
      issues: ["no-prefix"],
    });
  });

  it("просто имя пользователя", () => {
    expect(parseEmsNick("tommy")).toMatchObject({
      prefix: null,
      firstName: "tommy",
      lastName: null,
      staticId: null,
      issues: ["no-prefix", "no-static", "no-surname"],
    });
  });

  it("лишние части", () => {
    expect(parseEmsNick("PM | Томас Шелби | Стажёр | 104233")).toMatchObject({
      prefix: "PM",
      firstName: "Томас",
      staticId: "104233",
      issues: ["extra-parts"],
    });
  });

  it("пустой ник", () => {
    expect(parseEmsNick("")).toMatchObject({ issues: ["empty"] });
    expect(parseEmsNick(null)).toMatchObject({ issues: ["empty"] });
    expect(parseEmsNick(" | | ")).toMatchObject({ issues: ["empty"] });
  });
});

describe("emsDisplayName", () => {
  it("имя и фамилия", () => {
    expect(emsDisplayName(parseEmsNick("PM | Томас Шелби | 1"))).toBe("Томас Шелби");
    expect(emsDisplayName(parseEmsNick("tommy"))).toBe("tommy");
    expect(emsDisplayName(parseEmsNick(""))).toBeNull();
  });
});
