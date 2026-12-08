import { describe, expect, it } from "vitest";
import {
  checkNorms,
  daysSince,
  type EmsActor,
  type EmsRoleMapping,
  type EvidenceVerdict,
  emptyNorms,
  emsCan,
  evidenceItems,
  evidencePoints,
  type FormSchema,
  isEmptyNorm,
  normRankTargets,
  parseFormSchema,
  parseNorms,
  promotionNormScope,
  rankNorm,
  resolveEmsActor,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "ins", siteRole: "instructor", department: null },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `u${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

describe("нормативы", () => {
  it("ранги набора: отдел — с инструкторами до 16, IN до 3, старший состав с 10", () => {
    expect(normRankTargets("PM")).toHaveLength(15);
    expect(normRankTargets("IN")).toEqual([2, 3]);
    expect(normRankTargets("")).toEqual([10, 11, 12, 13, 14, 15, 16]);
    // №78: до 9 ранга и у инструкторов — норматив отдела, дальше — старшего состава.
    expect(promotionNormScope(who("pm"), "PM", 5)).toBe("PM");
    expect(promotionNormScope(who("pm", "hs"), "", 8)).toBe("PM");
    expect(promotionNormScope(who("pm", "hs"), "", 11)).toBe("");
    expect(promotionNormScope(who("pm", "ins"), "", 11)).toBe("PM");
    expect(promotionNormScope(who("pm", "ins", "hs"), "", 11)).toBe("");
    expect(promotionNormScope(null, "", 11)).toBe("");
  });

  it("пустые по умолчанию; проверка чисел и текста", () => {
    expect(isEmptyNorm(rankNorm(emptyNorms("PM"), 5))).toBe(true);
    const n = checkNorms("PM", {
      ranks: [
        { to: 5, minPoints: "40", note: "  ПМП = вакцина " },
        { to: 99, minPoints: 1 },
      ],
      weeklyMinPoints: 20,
      note: "",
    });
    expect(typeof n).toBe("object");
    if (typeof n === "string") return;
    expect(rankNorm(n, 5)).toEqual({ to: 5, minPoints: 40, note: "ПМП = вакцина" });
    expect(n.ranks).toHaveLength(15);
    expect(n.weeklyMinPoints).toBe(20);
    expect(checkNorms("PM", { ranks: [{ to: 3, minPoints: -1 }] })).toMatch(/Ранг 3, баллы/);
    expect(checkNorms("PM", { ranks: [{ to: 3, note: "x".repeat(301) }] })).toMatch(/пояснение/);
    const inNorms = checkNorms("IN", { weeklyMinPoints: 10 });
    expect(typeof inNorms !== "string" && inNorms.weeklyMinPoints).toBeNull();
  });

  it("чтение сохранённых: битые — пустые", () => {
    expect(parseNorms("PM", null)).toEqual(emptyNorms("PM"));
    expect(parseNorms("PM", "{oops")).toEqual(emptyNorms("PM"));
    expect(rankNorm(parseNorms("PM", '{"ranks":[{"to":2,"minPoints":3}]}'), 2)?.minPoints).toBe(3);
  });

  it("права: отдел — куратор отдела, старший состав и сроки — руководство", () => {
    const can = (a: EmsActor, department: "PM" | "DI" | null) =>
      emsCan(a, { permission: "configure", object: "reports", department }).allowed;
    const curator = who("pm", "curator");
    expect(can(curator, "PM")).toBe(true);
    expect(can(curator, "DI")).toBe(false);
    expect(can(curator, null)).toBe(false);
    expect(can(who("pm", "hs"), "PM")).toBe(false);
    expect(can(who("cd"), null)).toBe(true);
    expect(can(who("acd"), null)).toBe(true);
    expect(can(who("pm", "hs"), null)).toBe(false);
    expect(can(who("cd"), "DI")).toBe(true);
  });

  it("дни на ранге", () => {
    const at = new Date("2026-12-01T12:00:00Z");
    expect(daysSince(at, new Date("2026-12-04T11:59:00Z"))).toBe(2);
    expect(daysSince(at, new Date("2026-11-30T00:00:00Z"))).toBe(0);
  });
});

describe("веса и баллы", () => {
  const raw = {
    questions: [
      { id: "day", type: "photo", title: "ПМП день", maxFiles: 10, links: true, weight: 3 },
      { id: "night", type: "photo", title: "ПМП ночь", maxFiles: 10, links: false, weight: 5 },
      { id: "other", type: "photo", title: "Прочее", maxFiles: 10, links: false },
    ],
  };

  it("вес в схеме: пусто — null, неверный — ошибка", () => {
    const { schema, errors } = parseFormSchema(raw);
    expect(errors).toEqual([]);
    expect(schema.questions.map((q) => ("weight" in q ? q.weight : "—"))).toEqual([3, 5, null]);
    expect(parseFormSchema({ questions: [{ ...raw.questions[0], weight: -1 }] }).errors[0]).toMatch(/вес/);
    expect(parseFormSchema({ questions: [{ ...raw.questions[0], weight: "x" }] }).errors[0]).toMatch(/вес/);
  });

  it("пример ТЗ: 5 дневных + 10 ночных = 65; отклонённые исключаются", () => {
    const schema = parseFormSchema(raw).schema as FormSchema;
    const key = (n: number) => `forms/${String(n).padStart(24, "0")}.jpg`;
    const day = Array.from({ length: 5 }, (_, i) => key(i));
    const night = Array.from({ length: 10 }, (_, i) => key(100 + i));
    const items = evidenceItems(schema, {
      day: { files: day, links: [] },
      night: { files: night, links: [] },
      other: { files: [key(500)], links: [] },
    });
    const ratings = new Map<string, EvidenceVerdict>(items.map((i) => [i.id, "up"]));
    expect(evidencePoints(schema, items, ratings)).toEqual({
      weighted: true,
      preliminary: 65,
      confirmed: 65,
    });
    ratings.set(night[0]!, "down");
    ratings.set(day[0]!, "down");
    expect(evidencePoints(schema, items, ratings).confirmed).toBe(57);
    expect(evidencePoints({ questions: [] }, [], new Map()).weighted).toBe(false);
  });
});
