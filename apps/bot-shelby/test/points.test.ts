/** Баллы: формат изменения и порог «мало баллов» (cogs/points.py, utils/punishments.py). */
import { describe, expect, it } from "vitest";
import { signed } from "../src/modules/points";
import { crossedLow } from "../src/shared/punishments";

describe("баллы", () => {
  it("число со знаком, как f'{n:+}'", () => {
    expect([signed(5), signed(-3), signed(0)]).toEqual(["+5", "-3", "+0"]);
  });

  it("порог срабатывает только при пересечении сверху вниз", () => {
    expect(crossedLow(30, 20, 20)).toBe(true);
    expect(crossedLow(30, 10, 20)).toBe(true);
    expect(crossedLow(20, 10, 20)).toBe(false); // уже был на пороге
    expect(crossedLow(30, 25, 20)).toBe(false);
    expect(crossedLow(30, 0, null)).toBe(false); // уведомление выключено
  });
});
