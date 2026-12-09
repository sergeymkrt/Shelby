import { describe, expect, it } from "vitest";
import {
  answerText,
  archiveTypeOf,
  checkAnswers,
  evidenceItems,
  evidencePoints,
  formFileKindOf,
  isEvidenceBundle,
  parseEvidenceCount,
  type FormSchema,
  isTakeStale,
  isWeeklyLate,
  nextStatus,
  parseFormSchema,
  promotionCommand,
  SUBMISSION_TAKE_TIMEOUT_MS,
  tallyEvidence,
  WEEKLY_FORM_PRESETS,
  weeklyState,
  weeklyTerms,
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
const ZKEY = "forms/0123456789abcdef01234569.zip";
const ZKEY2 = "forms/0123456789abcdef0123456a.7z";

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
    expect(t).toEqual({ total: 3, up: 1, down: 1, unrated: 1, actions: 1, byQuestion: { p: 1 } });
  });

  it("архив и ссылка — одним пунктом, засчитывается указанное число действий", () => {
    const items = evidenceItems(schema, {
      p: { files: [KEY, ZKEY], links: ["https://disk.example/folder"] },
    });
    expect(items.map((i) => [i.id, i.kind])).toEqual([
      [KEY, "photo"],
      [ZKEY, "archive"],
      ["link:p:0", "link"],
    ]);
    expect(items.map((i) => isEvidenceBundle(i.kind))).toEqual([false, true, true]);
    const ratings = new Map<string, "up" | "down">([
      [KEY, "up"],
      [ZKEY, "up"],
      ["link:p:0", "up"],
    ]);
    const counts = new Map([
      [ZKEY, 40],
      // У отдельного файла число не учитывается: он всегда одно действие.
      [KEY, 9],
    ]);
    const t = tallyEvidence(items, ratings, counts);
    expect(t.up).toBe(3);
    expect(t.actions).toBe(1 + 40 + 1);
    expect(t.byQuestion).toEqual({ p: 42 });
    const weighted = {
      questions: schema.questions.map((q) => (q.id === "p" ? { ...q, weight: 0.5 } : q)),
    } as FormSchema;
    expect(evidencePoints(weighted, items, ratings, counts)).toEqual({
      weighted: true,
      preliminary: 21,
      confirmed: 21,
    });
    expect(evidencePoints(weighted, items, new Map(), counts).confirmed).toBe(0);
  });

  it("число действий пачки: целое от 1 до 500", () => {
    expect(parseEvidenceCount(1)).toBe(1);
    expect(parseEvidenceCount("40")).toBe(40);
    expect(parseEvidenceCount(500)).toBe(500);
    expect(parseEvidenceCount(0)).toBeNull();
    expect(parseEvidenceCount(501)).toBeNull();
    expect(parseEvidenceCount(2.5)).toBeNull();
    expect(parseEvidenceCount("abc")).toBeNull();
  });
});

describe("архивы в ответах формы", () => {
  it("принимаются в вопросах с фото и видео, тип — по имени файла", () => {
    expect(archiveTypeOf("Скрины недели.ZIP")).toBe("application/zip");
    expect(archiveTypeOf("a.rar")).toBe("application/vnd.rar");
    expect(archiveTypeOf("a.7z")).toBe("application/x-7z-compressed");
    expect(archiveTypeOf("a.tar.gz")).toBeNull();
    expect(formFileKindOf(ZKEY)).toBe("archive");
    expect(formFileKindOf(KEY)).toBe("photo");
    const { answers, errors } = checkAnswers(
      schema,
      { p: { files: [KEY, ZKEY], links: [] }, v: { files: [ZKEY2, VKEY, KEY], links: [] } },
      true,
    );
    expect(errors).toEqual({});
    expect(answers.p).toEqual({ files: [KEY, ZKEY], links: [] });
    // Фото в вопросе с видео по-прежнему не принимается.
    expect(answers.v).toEqual({ files: [ZKEY2, VKEY], links: [] });
    expect(answerText(schema.questions[1]!, { files: [KEY, ZKEY], links: [] })).toBe("фото: 1\nархивов: 1");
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

  it("недельник старшего состава: ЧТ 00:00 — ВС 08:00, до 23:59 ВС — «Поздно», дальше закрыт (№127)", () => {
    const t = weeklyTerms("", new Date("2026-12-04T12:00:00Z"));
    expect(t.start.toISOString()).toBe("2026-12-02T21:00:00.000Z");
    expect(t.due.toISOString()).toBe("2026-12-06T05:00:00.000Z");
    expect(t.close?.toISOString()).toBe("2026-12-06T21:00:00.000Z");
    const at = (iso: string) => weeklyState("", new Date(iso));
    expect(at("2026-12-02T20:59:59Z")).toBe("closed"); // среда 23:59 МСК
    expect(at("2026-12-02T21:00:00Z")).toBe("open"); // четверг 00:00
    expect(at("2026-12-05T21:30:00Z")).toBe("open"); // воскресенье 00:30
    expect(at("2026-12-06T04:59:59Z")).toBe("open");
    expect(at("2026-12-06T05:00:00Z")).toBe("late"); // воскресенье 08:00
    expect(at("2026-12-06T20:59:59Z")).toBe("late");
    expect(at("2026-12-06T21:00:00Z")).toBe("closed"); // понедельник 00:00
    // Основной состав — только ЧТ 00:00 — СБ 23:59, без «Поздно».
    const pm = (iso: string) => weeklyState("PM", new Date(iso));
    expect(pm("2026-12-02T20:59:59Z")).toBe("closed");
    expect(pm("2026-12-02T21:00:00Z")).toBe("open");
    expect(pm("2026-12-05T20:59:59Z")).toBe("open"); // суббота 23:59
    expect(pm("2026-12-05T21:00:00Z")).toBe("closed"); // воскресенье 00:00
  });

  it("стандартные недельники — корректные формы, у IN нет", () => {
    expect(WEEKLY_FORM_PRESETS.map((p) => p.department)).toEqual(["PM", "DI", "PSID", "HAD", ""]);
    for (const p of WEEKLY_FORM_PRESETS) expect(parseFormSchema(p.schema).errors).toEqual([]);
  });
});
