import { describe, expect, it } from "vitest";
import {
  evidenceItems,
  type FormSchema,
  isTakeStale,
  isWeeklyLate,
  nextStatus,
  parseFormSchema,
  promotionCommand,
  SUBMISSION_TAKE_TIMEOUT_MS,
  tallyEvidence,
  WEEKLY_FORM_PRESETS,
  weeklyWindow,
} from "../src/site";

const schema = {
  questions: [
    {
      id: "t",
      type: "text",
      title: "Текст",
      hint: "",
      required: false,
      showIf: null,
      multiline: false,
      maxLength: 100,
    },
    {
      id: "p",
      type: "photo",
      title: "Фото",
      hint: "",
      required: false,
      showIf: null,
      maxFiles: 5,
      links: true,
    },
    {
      id: "v",
      type: "video",
      title: "Видео",
      hint: "",
      required: false,
      showIf: null,
      maxFiles: 2,
      links: false,
    },
  ],
} as unknown as FormSchema;

const KEY = "forms/0123456789abcdef01234567.jpg";
const VKEY = "forms/0123456789abcdef01234568.mp4";

describe("доказательства", () => {
  it("файлы и ссылки по порядку вопросов", () => {
    const items = evidenceItems(schema, {
      t: "x",
      p: { files: [KEY], links: ["https://imgur.com/a"] },
      v: { files: [VKEY], links: [] },
    });
    expect(items.map((i) => [i.id, i.kind])).toEqual([
      [KEY, "photo"],
      ["link:p:0", "link"],
      [VKEY, "video"],
    ]);
  });

  it("счётчики: оценки лишних ключей не считаются", () => {
    const items = evidenceItems(schema, {
      p: { files: [KEY], links: ["https://a.b"] },
      v: { files: [VKEY], links: [] },
    });
    const t = tallyEvidence(
      items,
      new Map([
        [KEY, "up"],
        ["link:p:0", "down"],
        ["forms/gone.jpg", "up"],
      ]),
    );
    expect(t).toEqual({ total: 3, up: 1, down: 1, unrated: 1, byQuestion: { p: 1 } });
  });
});

describe("бронь заявки", () => {
  it("перехват — через 30 минут; снять бронь — обратно в ожидание", () => {
    const at = new Date("2026-12-04T10:00:00Z");
    expect(isTakeStale(null)).toBe(false);
    expect(isTakeStale(at, new Date(at.getTime() + SUBMISSION_TAKE_TIMEOUT_MS - 1))).toBe(false);
    expect(isTakeStale(at, new Date(at.getTime() + SUBMISSION_TAKE_TIMEOUT_MS))).toBe(true);
    expect(nextStatus("taken", "takeover")).toBe("taken");
    expect(nextStatus("taken", "release")).toBe("pending");
    expect(nextStatus("pending", "takeover")).toBeNull();
    expect(nextStatus("pending", "release")).toBeNull();
  });
});

describe("команда кадрового бота", () => {
  it("как в ТЗ, без скобок", () => {
    expect(
      promotionCommand({ discordId: "186563271178977280", from: 3, to: 4, link: "https://x.y/r/abc" }),
    ).toBe("/повышение пользователь: <@186563271178977280> был: 3 стал: 4 причина: https://x.y/r/abc");
  });
});

describe("недельники", () => {
  it("окно — четверг 00:00 — суббота 23:59 МСК", () => {
    // 2026-12-04 — пятница.
    const { start, end } = weeklyWindow(new Date("2026-12-04T12:00:00Z"));
    expect(start.toISOString()).toBe("2026-12-02T21:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-05T21:00:00.000Z");
    const startOf = (iso: string) => weeklyWindow(new Date(iso)).start.toISOString();
    // Воскресенье 23:30 МСК — та же неделя; понедельник 01:30 МСК (в UTC ещё воскресенье) — следующая.
    expect(startOf("2026-12-06T20:30:00Z")).toBe("2026-12-02T21:00:00.000Z");
    expect(startOf("2026-12-06T22:30:00Z")).toBe("2026-12-09T21:00:00.000Z");
    expect(isWeeklyLate(new Date("2026-12-02T20:59:59Z"))).toBe(true);
    expect(isWeeklyLate(new Date("2026-12-02T21:00:00Z"))).toBe(false);
    expect(isWeeklyLate(new Date("2026-12-05T20:59:59Z"))).toBe(false);
    expect(isWeeklyLate(new Date("2026-12-05T21:00:00Z"))).toBe(true);
  });

  it("стандартные недельники — корректные формы, у IN нет", () => {
    expect(WEEKLY_FORM_PRESETS.map((p) => p.department)).toEqual(["PM", "DI", "PSID", "HAD", ""]);
    for (const p of WEEKLY_FORM_PRESETS) expect(parseFormSchema(p.schema).errors).toEqual([]);
  });
});
