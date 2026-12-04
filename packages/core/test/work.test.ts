import { describe, expect, it } from "vitest";
import {
  checkBriefingDraft,
  checkWorkAnswer,
  checkWorkRequestDraft,
  checkWorkRules,
  DEFAULT_WORK_RULES,
  emsCan,
  FORM_MEDIA_KEY,
  parseWorkRules,
  resolveEmsActor,
  workDueAt,
  workRequestPhase,
} from "../src/site";

const ME = "100000000000000001";
const ORG = "100000000000000002";
const NOW = new Date("2026-12-04T10:00:00.000Z"); // 13:00 МСК
const PHOTO = "forms/0123456789abcdef01234567.png";
const VIDEO = "forms/0123456789abcdef01234567.mp4";

describe("контроль работы: отчёт после брифинга", () => {
  const ok = {
    organizerId: ORG,
    periodFrom: "2026-12-04T11:40",
    periodTo: "2026-12-04T12:40",
    work: " ПМП ",
    evidence: { files: [PHOTO, VIDEO], links: ["https://x.test/a"] },
  };
  it("организатор из списка, период, работа, доказательства", () => {
    expect(checkBriefingDraft(ok, ME, FORM_MEDIA_KEY, NOW)).toMatchObject({
      organizerId: ORG,
      periodFrom: new Date("2026-12-04T08:40:00.000Z"),
      work: "ПМП",
      evidence: { files: [PHOTO, VIDEO], links: ["https://x.test/a"] },
    });
    expect(checkBriefingDraft({ ...ok, organizerId: "Amelia Casta" }, ME, FORM_MEDIA_KEY, NOW)).toMatch(
      /из списка/,
    );
    expect(checkBriefingDraft({ ...ok, organizerId: ME }, ME, FORM_MEDIA_KEY, NOW)).toMatch(/другой/);
    expect(checkBriefingDraft({ ...ok, work: "" }, ME, FORM_MEDIA_KEY, NOW)).toMatch(/работу/);
    expect(
      checkBriefingDraft({ ...ok, evidence: { files: [], links: [] } }, ME, FORM_MEDIA_KEY, NOW),
    ).toMatch(/доказательства/);
    expect(checkBriefingDraft({ ...ok, evidence: { files: ["x.png"] } }, ME, FORM_MEDIA_KEY, NOW)).toMatch(
      /загрузите/,
    );
  });

  it("период: конец позже начала, уже прошёл, не длиннее суток", () => {
    expect(checkBriefingDraft({ ...ok, periodTo: "2026-12-04T11:00" }, ME, FORM_MEDIA_KEY, NOW)).toMatch(
      /позже начала/,
    );
    expect(checkBriefingDraft({ ...ok, periodTo: "2026-12-04T15:00" }, ME, FORM_MEDIA_KEY, NOW)).toMatch(
      /не закончился/,
    );
    expect(checkBriefingDraft({ ...ok, periodFrom: "2026-12-02T11:00" }, ME, FORM_MEDIA_KEY, NOW)).toMatch(
      /суток/,
    );
  });

  it("лимиты доказательств: 200 фото и 10 видео", () => {
    const many = (n: number, ext: string) =>
      Array.from({ length: n }, (_, i) => `forms/${i.toString(16).padStart(24, "0")}.${ext}`);
    expect(
      checkWorkAnswer({ work: "w", evidence: { files: many(200, "png") } }, FORM_MEDIA_KEY),
    ).toMatchObject({
      work: "w",
    });
    expect(checkWorkAnswer({ work: "w", evidence: { files: many(201, "png") } }, FORM_MEDIA_KEY)).toMatch(
      /фото/,
    );
    expect(checkWorkAnswer({ work: "w", evidence: { files: many(11, "mp4") } }, FORM_MEDIA_KEY)).toMatch(
      /видео/,
    );
  });
});

describe("контроль работы: запрос", () => {
  it("последние N минут или от–до; у себя нельзя", () => {
    expect(checkWorkRequestDraft({ subjectId: ORG, minutes: 30, note: " a " }, ME, NOW)).toEqual({
      subjectId: ORG,
      periodFrom: new Date(NOW.getTime() - 30 * 60_000),
      periodTo: NOW,
      note: "a",
    });
    expect(
      checkWorkRequestDraft(
        { subjectId: ORG, periodFrom: "2026-12-04T12:00", periodTo: "2026-12-04T12:30" },
        ME,
        NOW,
      ),
    ).toMatchObject({ periodTo: new Date("2026-12-04T09:30:00.000Z") });
    expect(checkWorkRequestDraft({ subjectId: ME, minutes: 30 }, ME, NOW)).toMatch(/себя/);
    expect(checkWorkRequestDraft({ subjectId: ORG }, ME, NOW)).toMatch(/период/);
  });

  it("срок ответа и состояние", () => {
    const due = workDueAt(NOW, DEFAULT_WORK_RULES);
    expect(due).toEqual(new Date(NOW.getTime() + 2 * 3_600_000));
    expect(workRequestPhase({ status: "open", dueAt: due }, NOW)).toBe("open");
    expect(workRequestPhase({ status: "open", dueAt: due }, due)).toBe("overdue");
    expect(workRequestPhase({ status: "answered", dueAt: due }, due)).toBe("answered");
  });

  it("настройки: срок 1–72 ч, периоды сортируются, мусор — по умолчанию", () => {
    expect(checkWorkRules({ responseHours: "3", periodPresets: [60, 30, 30], note: "" })).toEqual({
      responseHours: 3,
      periodPresets: [30, 60],
      note: "",
    });
    expect(checkWorkRules({ responseHours: 0 })).toMatch(/часов/);
    expect(parseWorkRules("{bad")).toEqual(DEFAULT_WORK_RULES);
    expect(parseWorkRules(null).responseHours).toBe(2);
  });
});

describe("контроль работы: права (Г5в, §7.4)", () => {
  const map = [
    { discordRoleId: "e", siteRole: "employee" as const, department: null },
    { discordRoleId: "hs", siteRole: "high_staff" as const, department: null },
    { discordRoleId: "had", siteRole: "department" as const, department: "HAD" as const },
    { discordRoleId: "pm", siteRole: "department" as const, department: "PM" as const },
    { discordRoleId: "ins", siteRole: "instructor" as const, department: "PM" as const },
    { discordRoleId: "acd", siteRole: "acd" as const, department: null },
  ];
  const actor = (id: string, ...roleIds: string[]) =>
    resolveEmsActor({ discordId: id, roleIds, mappings: map });
  const hsHad = actor("1", "e", "hs", "had");
  const had = actor("2", "e", "had");
  const ins = actor(ORG, "e", "pm", "ins");
  const plain = actor("4", "e", "pm");
  const acd = actor("5", "e", "acd");
  const report = (organizerId: string, createdAt = NOW) => ({
    object: "work" as const,
    authorId: ME,
    subjectId: ME,
    organizerId,
    createdAt,
    now: new Date(NOW.getTime() + 60 * 60_000),
  });

  it("проверяют: HighStaff HAD — все; остальные — только где организатор", () => {
    expect(emsCan(hsHad, { ...report("9"), permission: "approve" }).allowed).toBe(true);
    expect(emsCan(had, { ...report("9"), permission: "approve" }).allowed).toBe(false);
    expect(emsCan(had, { ...report(had.discordId), permission: "approve" }).allowed).toBe(true);
    expect(emsCan(ins, { ...report(ORG), permission: "approve" }).allowed).toBe(true);
    expect(emsCan(plain, { ...report(plain.discordId), permission: "approve" }).allowed).toBe(false);
    // ACD — не раньше 30 минут после подачи.
    expect(emsCan(acd, { ...report("9"), permission: "approve" }).allowed).toBe(true);
    expect(
      emsCan(acd, { ...report("9", new Date(NOW.getTime() + 50 * 60_000)), permission: "approve" }).allowed,
    ).toBe(false);
  });

  it("видят и запрашивают", () => {
    expect(emsCan(had, { permission: "view_all", object: "work" }).allowed).toBe(true);
    expect(emsCan(ins, { permission: "view_all", object: "work" }).allowed).toBe(false);
    expect(emsCan(ins, { permission: "view", object: "work", organizerId: ORG }).allowed).toBe(true);
    expect(emsCan(ins, { permission: "view", object: "work", organizerId: "9" }).allowed).toBe(false);
    expect(emsCan(plain, { permission: "view", object: "work" }).allowed).toBe(false);
    const ask = (department: "PM" | "DI") => ({
      permission: "create" as const,
      object: "work" as const,
      department,
      subjectId: "9",
    });
    expect(emsCan(had, ask("DI")).allowed).toBe(true);
    expect(emsCan(ins, ask("PM")).allowed).toBe(true);
    expect(emsCan(ins, ask("DI")).allowed).toBe(false);
    expect(emsCan(plain, ask("PM")).allowed).toBe(false);
    // Свой отчёт после брифинга подаёт любой сотрудник.
    expect(emsCan(plain, { permission: "create", object: "work", subjectId: plain.discordId }).allowed).toBe(
      true,
    );
  });
});
