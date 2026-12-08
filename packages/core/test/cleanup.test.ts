import { describe, expect, it } from "vitest";
import { checkCleanup } from "../src/site/cleanup";

describe("очистка данных", () => {
  it("только известные группы и только с набранным словом", () => {
    expect(checkCleanup(["punishments", "reports", "reports"], " ОЧИСТИТЬ ")).toEqual([
      "reports",
      "punishments",
    ]);
    expect(checkCleanup([], "ОЧИСТИТЬ")).toBe("Выберите, что очистить.");
    expect(checkCleanup("reports", "ОЧИСТИТЬ")).toBe("Выберите, что очистить.");
    expect(checkCleanup(["reports", "charter"], "ОЧИСТИТЬ")).toBe("Обновите страницу.");
    expect(checkCleanup(["toString"], "ОЧИСТИТЬ")).toBe("Обновите страницу.");
    expect(checkCleanup(["reports"], "очистить")).toBe("Наберите ОЧИСТИТЬ.");
    expect(checkCleanup(["reports"], undefined)).toBe("Наберите ОЧИСТИТЬ.");
  });
});
