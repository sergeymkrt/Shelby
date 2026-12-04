import { describe, expect, it } from "vitest";
import {
  actionWeek,
  countActions,
  parseActionWeek,
  rankActionKind,
  shiftActionWeek,
  submissionActionKey,
  weeklyReportWeek,
} from "../src/site";

describe("журнал служебных действий (§9.6)", () => {
  it("неделя ПН–ВС по МСК", () => {
    // 2026-12-06 — воскресенье; 20:30Z = 23:30 МСК того же дня.
    const sun = actionWeek(new Date("2026-12-06T20:30:00Z"));
    expect(sun.key).toBe("2026-11-30");
    expect(sun.start.toISOString()).toBe("2026-11-29T21:00:00.000Z");
    expect(sun.end.toISOString()).toBe("2026-12-06T21:00:00.000Z");
    // 22:30Z — уже понедельник 01:30 МСК: следующая неделя.
    expect(actionWeek(new Date("2026-12-06T22:30:00Z")).key).toBe("2026-12-07");
    expect(actionWeek(new Date("2026-11-29T21:00:00Z")).key).toBe("2026-11-30");
    expect(shiftActionWeek(sun, -1).key).toBe("2026-11-23");
    expect(shiftActionWeek(sun, 1).start.toISOString()).toBe("2026-12-06T21:00:00.000Z");
  });

  it("неделя из адреса", () => {
    expect(parseActionWeek("2026-12-03")?.key).toBe("2026-11-30");
    expect(parseActionWeek("2026-11-30")?.key).toBe("2026-11-30");
    expect(parseActionWeek("2026-13-40")).toBeNull();
    expect(parseActionWeek("вчера")).toBeNull();
    expect(parseActionWeek(undefined)).toBeNull();
  });

  it("недельник — за свою неделю, поздний в ПН–СР — за прошлую", () => {
    expect(weeklyReportWeek(new Date("2026-12-03T10:00:00Z")).key).toBe("2026-11-30"); // ЧТ
    expect(weeklyReportWeek(new Date("2026-12-06T15:00:00Z")).key).toBe("2026-11-30"); // ВС, поздно
    expect(weeklyReportWeek(new Date("2026-12-08T10:00:00Z")).key).toBe("2026-11-30"); // ВТ, поздно
    expect(weeklyReportWeek(new Date("2026-12-10T10:00:00Z")).key).toBe("2026-12-07"); // ЧТ
  });

  it("ключи и виды действий", () => {
    expect(submissionActionKey(12, 0)).toBe("submission:12:0");
    expect(rankActionKind(null, 3)).toEqual({ kind: "rank_assign", result: "grant" });
    expect(rankActionKind(3, 4)).toEqual({ kind: "rank_promote", result: "up" });
    expect(rankActionKind(4, 3)).toEqual({ kind: "rank_assign", result: "down" });
  });

  it("сводка не считает отменённые и чужие виды", () => {
    const at = new Date();
    const counts = countActions([
      { kind: "report_review", cancelledAt: null },
      { kind: "report_review", cancelledAt: at },
      { kind: "report_review", cancelledAt: null },
      { kind: "rank_promote", cancelledAt: null },
      { kind: "что-то", cancelledAt: null },
    ]);
    expect([...counts]).toEqual([
      ["report_review", 2],
      ["rank_promote", 1],
    ]);
  });
});
