import { describe, expect, it } from "vitest";
import {
  checkPromotionTerms,
  DEFAULT_PROMOTION_TERMS as D,
  parsePromotionTerms,
  promotedToday,
  promotionDue,
} from "../src/site";

describe("сроки повышения (№78)", () => {
  it("до 23:59 МСК последнего дня; с 9 ранга срока нет", () => {
    const since = new Date("2026-12-07T18:00:00Z"); // 21:00 МСК 07.12
    expect(promotionDue(1, since, D)).toEqual(new Date("2026-12-08T20:59:00Z"));
    expect(promotionDue(8, since, D)).toEqual(new Date("2026-12-20T20:59:00Z"));
    expect(promotionDue(9, since, D)).toBeNull();
    expect(promotionDue(1, since, { days: [null] })).toBeNull();
  });

  it("раз в календарные сутки МСК: 07.12 21:00 → можно с 00:00 08.12", () => {
    const at = new Date("2026-12-07T18:00:00Z");
    const up = [{ rankFrom: 2, rankTo: 3, at }];
    expect(promotedToday(up, new Date("2026-12-07T20:59:00Z"))).toBe(true);
    expect(promotedToday(up, new Date("2026-12-07T21:00:00Z"))).toBe(false);
    // Выдача и понижение — не повышение.
    expect(promotedToday([{ rankFrom: null, rankTo: 3, at }], at)).toBe(false);
    expect(promotedToday([{ rankFrom: 4, rankTo: 3, at }], at)).toBe(false);
  });

  it("проверка и чтение", () => {
    expect(checkPromotionTerms(D)).toEqual(D);
    expect(checkPromotionTerms({ days: [0] })).toMatch(/1 → 2/);
    expect(checkPromotionTerms({ days: [5] })).toEqual({ days: [5, ...Array<null>(7).fill(null)] });
    expect(parsePromotionTerms("{")).toEqual(D);
    expect(parsePromotionTerms(null)).toEqual(D);
  });
});
