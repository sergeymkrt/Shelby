import { describe, expect, it } from "vitest";
import { CHANGELOG, changelogMessage, parseChangelogSettings, pendingChangelog } from "../src/site";

describe("список изменений", () => {
  it("записи: разные id с датой, не пустые, помещаются в пост", () => {
    expect(new Set(CHANGELOG.map((e) => e.id)).size).toBe(CHANGELOG.length);
    for (const e of CHANGELOG) {
      expect(e.id).toMatch(/^\d{4}-(0[1-9]|1[0-2])-\d{2}(-\d+)?$/);
      const text = changelogMessage(e).embeds![0]!.description!;
      expect(text.length).toBeGreaterThan(0);
      expect(text.length).toBeLessThan(4000);
    }
  });

  it("публикуется то, что после последней; впервые — только свежая", () => {
    const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const ids = (p: string | null) => pendingChangelog(p, list).map((e) => e.id);
    expect(ids(null)).toEqual(["c"]);
    expect(ids("a")).toEqual(["b", "c"]);
    expect(ids("c")).toEqual([]);
  });

  it("пост: дата и только заполненные разделы", () => {
    const m = changelogMessage({ id: "2026-12-08-2", added: ["Раз", "Два"], fixed: ["Три"] });
    expect(m.embeds![0]).toMatchObject({
      title: "Обновление сайта EMS · 8 декабря",
      description: "**✨ Новое**\n• Раз\n• Два\n\n**🐞 Исправлено**\n• Три",
    });
    expect(parseChangelogSettings("не json")).toEqual({ channelId: null, posted: null });
  });
});
