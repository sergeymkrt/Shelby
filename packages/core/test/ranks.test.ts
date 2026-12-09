import { describe, expect, it } from "vitest";
import {
  canFillPromotion,
  canSeeForm,
  checkAuditUrl,
  type EmsActor,
  type EmsRoleMapping,
  emsCan,
  isEmsRank,
  checkNorms,
  PROMOTION_FORM_PRESETS,
  parseFormSchema,
  positionRankCap,
  promotionActionsNeeded,
  promotionOptions,
  resolveEmsActor,
  submissionEmbed,
  trackDepartment,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
  { discordRoleId: "head", siteRole: "head", department: "PM" },
];

let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `u${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

describe("ранги", () => {
  it("ранг — целое от 1 до 16", () => {
    expect(isEmsRank(1)).toBe(true);
    expect(isEmsRank(16)).toBe(true);
    expect(isEmsRank(0)).toBe(false);
    expect(isEmsRank(17)).toBe(false);
    expect(isEmsRank(2.5)).toBe(false);
    expect(isEmsRank("3")).toBe(false);
  });

  it("без ранга отчёта на повышение нет", () => {
    expect(promotionOptions(who("pm"), null)).toEqual([]);
  });

  it("вне своего трека: руководство — любой отчёт, HighStaff — своего отдела и High Staff", () => {
    for (const d of ["PM", "IN", "DI", ""]) {
      expect(canFillPromotion(who("acd"), d)).toBe(true);
      expect(canFillPromotion(who("pm", "instr"), d)).toBe(false);
    }
    const pm = who("pm", "hs");
    expect(["PM", "", "IN", "DI"].map((d) => canFillPromotion(pm, d))).toEqual([true, true, false, false]);
    expect(canFillPromotion(who("di", "hs"), "IN")).toBe(true);
  });

  it("формы: общие и своего отдела, отчёты High Staff — старшему составу, руководству — все", () => {
    const form = (
      department: string,
      slug = "x",
      rightsObject = "staff",
      reportKind: string | null = null,
    ) => ({
      slug,
      department,
      rightsObject,
      reportKind,
      staffKind: null as string | null,
    });
    const weekly = form("", "high-staff-weekly", "reports", "weekly");
    const promotion = form("", "high-staff-promotion", "reports", "promotion");
    const intern = who("in");
    expect(canSeeForm(intern, form(""), 2)).toBe(true);
    expect(canSeeForm(intern, form("IN"), 2)).toBe(true);
    expect(canSeeForm(intern, form("PM"), 2)).toBe(false);
    expect(canSeeForm(intern, weekly, 2)).toBe(false);
    expect(canSeeForm(intern, promotion, 2)).toBe(false);
    expect(canSeeForm(intern, form("PSID", "therapist-application"), 3)).toBe(false);
    expect(canSeeForm(who("pm"), form("PSID", "therapist-application"), 5)).toBe(true);
    const transfer = { ...form("", "transfer"), staffKind: "transfer" };
    expect([null, 2, 3].map((r) => canSeeForm(intern, transfer, r))).toEqual([false, false, false]);
    expect(canSeeForm(who("pm"), transfer, 2)).toBe(true);
    expect(canSeeForm(intern, form("PSID", "therapist-report"), 2)).toBe(false);
    expect(canSeeForm({ ...intern, therapist: true }, form("PSID", "therapist-report"), 2)).toBe(true);
    expect(canSeeForm(who("pm"), promotion, 10)).toBe(true);
    expect(canSeeForm(who("pm", "instr"), promotion, 5)).toBe(true);
    expect(canSeeForm(who("pm", "instr"), weekly, 5)).toBe(false);
    expect(canSeeForm(who("di", "hs"), form("IN"), 10)).toBe(true);
    expect(canSeeForm(who("pm", "hs"), form("DI"), 10)).toBe(false);
    expect(canSeeForm(who("pm", "hs"), weekly, 10)).toBe(true);
    expect(canSeeForm(who("acd"), form("HAD"), null)).toBe(true);
  });

  it("обычный состав: отчёт своего отдела на следующий ранг", () => {
    expect(promotionOptions(who("pm"), 5)).toEqual([
      { track: { kind: "department", department: "PM" }, from: 5, to: 6, blocked: null },
    ]);
  });

  it("9 → 10 — назначение, не отчёт", () => {
    const [o] = promotionOptions(who("pm"), 9);
    expect(o!.to).toBeNull();
    expect(o!.blocked).toMatch(/назначение/);
  });

  it("IN повышается до 3, дальше — перевод", () => {
    expect(promotionOptions(who("in"), 2)[0]!.to).toBe(3);
    const [o] = promotionOptions(who("in"), 3);
    expect(o!.to).toBeNull();
    expect(o!.blocked).toMatch(/перевод в PM/);
  });

  it("два отдела — два варианта", () => {
    expect(
      promotionOptions(who("pm", "di"), 4)
        .map((o) => trackDepartment(o.track))
        .sort(),
    ).toEqual(["DI", "PM"]);
  });

  it("инструктор, HighStaff, руководство и ранги 10+ — отчёт High Staff", () => {
    for (const [actor, rank] of [
      [who("pm", "instr"), 5],
      [who("pm", "hs"), 7],
      [who("acd"), 12],
      [who("pm"), 11],
    ] as const) {
      const options = promotionOptions(actor, rank);
      expect(options).toHaveLength(1);
      expect(options[0]!.track).toEqual({ kind: "high_staff" });
      expect(options[0]!.to).toBe(rank + 1);
    }
    expect(promotionOptions(who("hs", "pm"), 12)[0]!.to).toBe(13);
    for (const rank of [13, 14, 16]) expect(promotionOptions(who("hs", "pm"), rank)[0]!.to).toBeNull();
    expect(promotionOptions({ ...who("hs"), dcd: true }, 14)[0]!.to).toBeNull();
    expect(promotionOptions({ ...who("hs"), cd: true }, 15)[0]!.to).toBeNull();
  });

  it("ссылка на кадровый аудит — только http(s)", () => {
    expect(checkAuditUrl(" https://discord.com/channels/1/2/3 ")).toBe("https://discord.com/channels/1/2/3");
    expect(checkAuditUrl("javascript:alert(1)")).toBeNull();
    expect(checkAuditUrl("не ссылка")).toBeNull();
    expect(checkAuditUrl("")).toBeNull();
    expect(checkAuditUrl(`https://x.ru/${"a".repeat(600)}`)).toBeNull();
  });
});

describe("права на ранги", () => {
  const subject = (d: "PM" | "IN" | null) => ({
    permission: "assign" as const,
    object: "ranks" as const,
    department: d,
    subjectId: "someone",
  });

  it("HighStaff — только своего отдела", () => {
    const hs = who("pm", "hs");
    expect(emsCan(hs, subject("PM")).allowed).toBe(true);
    expect(emsCan(hs, subject("IN")).allowed).toBe(false);
  });

  it("ACD и CD — всем, обычный сотрудник и инструктор — никому", () => {
    expect(emsCan(who("acd"), subject("IN")).allowed).toBe(true);
    expect(emsCan(who("cd"), subject(null)).allowed).toBe(true);
    expect(emsCan(who("pm"), subject("PM")).allowed).toBe(false);
    expect(emsCan(who("pm", "instr"), subject("PM")).allowed).toBe(false);
  });

  it("себе ранг не меняет никто, даже CD", () => {
    const cd = who("cd");
    expect(emsCan(cd, { ...subject("PM"), subjectId: cd.discordId }).allowed).toBe(false);
  });
});

describe("стандартные формы повышения", () => {
  it("шесть форм: пять отделов и High Staff, адреса не повторяются", () => {
    expect(PROMOTION_FORM_PRESETS.map((p) => trackDepartment(p.track)).sort()).toEqual(
      ["", "DI", "HAD", "IN", "PM", "PSID"].sort(),
    );
    expect(new Set(PROMOTION_FORM_PRESETS.map((p) => p.slug)).size).toBe(PROMOTION_FORM_PRESETS.length);
  });

  it("каждая схема проходит проверку конструктора без изменений", () => {
    for (const p of PROMOTION_FORM_PRESETS) {
      const { schema, errors } = parseFormSchema(JSON.parse(JSON.stringify(p.schema)));
      expect(errors, p.slug).toEqual([]);
      expect(schema, p.slug).toEqual(p.schema);
    }
  });

  it("в формах нет вопросов про имя, Static и ранг — их подставляет сайт", () => {
    for (const p of PROMOTION_FORM_PRESETS)
      for (const q of p.schema.questions) expect(q.title).not.toMatch(/ранг|Static|Имя|Discord ID/i);
  });

  it("ранг попадает в копию для Discord", () => {
    const msg = submissionEmbed({
      formTitle: "Отчёт",
      number: 1,
      link: "/r/x",
      anonymous: false,
      author: { name: "Имя", staticId: "1", discordId: "2" },
      rank: { from: 5, to: 6 },
      schema: { questions: [] },
      answers: {},
    });
    expect(msg.embeds?.[0]?.fields).toContainEqual({ name: "Ранг", value: "5 → 6" });
  });
});

describe("повышение с должностью (№121)", () => {
  it("потолок ранга — по старшей должности, у руководства — свой", () => {
    expect(positionRankCap(who("pm", "instr"))).toEqual({ cap: 10, title: "инструктора" });
    expect(positionRankCap(who("pm", "instr", "head"))?.cap).toBe(12);
    expect(positionRankCap(who("acd"))?.cap).toBe(14);
    expect(positionRankCap(who("pm"))).toBeNull();
  });

  it("на потолке повышаться отчётом нельзя", () => {
    const [ins] = promotionOptions(who("pm", "instr"), 10);
    expect(ins).toMatchObject({ to: null, blocked: expect.stringMatching(/до 10 ранга/) });
    expect(promotionOptions(who("pm", "instr"), 9)[0]).toMatchObject({ to: 10, blocked: null });
    expect(promotionOptions(who("pm", "head"), 11)[0]).toMatchObject({ to: 12 });
    expect(promotionOptions(who("pm", "head"), 12)[0]).toMatchObject({ to: null });
  });

  it("действий нужно 5; инструктору — сколько задал отдел", () => {
    expect(promotionActionsNeeded(who("pm", "head"), 2)).toBe(5);
    expect(promotionActionsNeeded(who("pm", "instr"), 2)).toBe(2);
    expect(promotionActionsNeeded(who("pm", "instr"), null)).toBe(5);
    expect(promotionActionsNeeded(who("pm"), 2)).toBeNull();
  });

  it("число действий инструктора — в нормативах отдела, у IN и старшего состава поля нет", () => {
    expect(checkNorms("PM", { ranks: [], instructorActions: "3" })).toMatchObject({ instructorActions: 3 });
    expect(checkNorms("PM", { ranks: [], instructorActions: -1 })).toMatch(/инструктора/);
    expect(checkNorms("IN", { ranks: [], instructorActions: 3 })).toMatchObject({ instructorActions: null });
    expect(checkNorms("", { ranks: [], instructorActions: 3 })).toMatchObject({ instructorActions: null });
  });
});
