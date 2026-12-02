/** Время до следующей проверки дней рождения (раз в день по Москве). */
import { describe, expect, it } from "vitest";
import { msUntilNext } from "../src/modules/birthdays";

const H = 3_600_000;

describe("msUntilNext", () => {
  it("до 10:00 МСК сегодня", () => {
    expect(msUntilNext("10:00", new Date("2026-12-02T09:00:00+03:00"))).toBe(H);
  });
  it("после 10:00 — завтра", () => {
    expect(msUntilNext("10:00", new Date("2026-12-02T10:00:00+03:00"))).toBe(24 * H);
    expect(msUntilNext("10:00", new Date("2026-12-02T23:00:00+03:00"))).toBe(11 * H);
  });
  it("поздний вечер МСК, когда в UTC ещё прошлый день", () => {
    expect(msUntilNext("02:00", new Date("2026-12-02T01:00:00+03:00"))).toBe(H);
    expect(msUntilNext("00:30", new Date("2026-12-01T23:30:00+03:00"))).toBe(H);
  });
});
