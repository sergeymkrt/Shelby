import { describe, expect, it } from "vitest";
import {
  checkDutyFix,
  checkDutyRules,
  checkDutyStart,
  checkDutyStop,
  checkQualificationGrant,
  checkQualificationRevoke,
  DEFAULT_DUTY_RULES,
  DUTY_RULES_SCOPE,
  dutyMinutes,
  dutyTitle,
  type EmsActor,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  minutesText,
  parseDutyRules,
  QUALIFICATION_FORM_PRESETS,
  resolveEmsActor,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "psid", siteRole: "department", department: "PSID" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `x${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });
const can = (a: EmsActor, r: EmsRightsRequest) => emsCan(a, r).allowed;

describe("дежурства: настройки и ввод", () => {
  it("по умолчанию — автозакрытие через 6 часов; область короче 8 знаков", () => {
    expect(parseDutyRules(null)).toEqual(DEFAULT_DUTY_RULES);
    expect(parseDutyRules("{")).toEqual(DEFAULT_DUTY_RULES);
    expect(DEFAULT_DUTY_RULES.autoCloseHours).toBe(6);
    expect(DUTY_RULES_SCOPE.length).toBeLessThanOrEqual(8);
    expect(checkDutyRules({ autoCloseHours: "8", note: " x " })).toEqual({ autoCloseHours: 8, note: "x" });
    expect(checkDutyRules({ autoCloseHours: 0 })).toMatch(/часов/);
    expect(checkDutyRules({ autoCloseHours: 25 })).toMatch(/часов/);
  });

  it("начало: больница и тип из списка", () => {
    expect(checkDutyStart({ hospital: "sandy", kind: "hospital" })).toEqual({
      hospital: "sandy",
      kind: "hospital",
    });
    expect(checkDutyStart({ hospital: "lsmc", kind: "hospital" })).toMatch(/больницу/);
    expect(checkDutyStart({ hospital: "elsh", kind: "x" })).toMatch(/тип/);
  });

  it("ПМП — без больницы", () => {
    expect(checkDutyStart({ kind: "fa" })).toEqual({ hospital: "", kind: "fa" });
    expect(checkDutyStart({ hospital: "elsh", kind: "fa" })).toEqual({ hospital: "", kind: "fa" });
    expect(dutyTitle({ hospital: "", kind: "fa" })).toBe("ПМП");
    expect(dutyTitle({ hospital: "elsh", kind: "hospital" })).toBe("ELSH · Больница");
  });

  it("исправление: МСК, конец позже начала, не дольше суток, не в будущем, с причиной", () => {
    const now = new Date("2026-12-05T12:00:00Z"); // 15:00 МСК
    expect(
      checkDutyFix({ startedAt: "2026-12-05T10:00", endedAt: "2026-12-05T12:30", reason: " забыл " }, now),
    ).toEqual({
      startedAt: new Date("2026-12-05T07:00:00Z"),
      endedAt: new Date("2026-12-05T09:30:00Z"),
      reason: "забыл",
    });
    const ok = { startedAt: "2026-12-05T10:00", endedAt: "2026-12-05T12:30", reason: "x" };
    expect(checkDutyFix({ ...ok, endedAt: "2026-12-05T09:00" }, now)).toMatch(/позже/);
    expect(checkDutyFix({ ...ok, startedAt: "2026-12-04T10:00" }, now)).toMatch(/24/);
    expect(checkDutyFix({ ...ok, endedAt: "2026-12-05T16:00" }, now)).toMatch(/не наступил/);
    expect(checkDutyFix({ ...ok, reason: "" }, now)).toMatch(/причину/);
    expect(checkDutyFix({ ...ok, startedAt: "вчера" }, now)).toMatch(/МСК/);
  });

  it("минуты в окне: обрезка по краям, идущее — до сейчас", () => {
    const h = (x: number) => new Date(Date.UTC(2026, 11, 5, x));
    const window = { start: h(10), end: h(20) };
    expect(
      dutyMinutes(
        [
          { startedAt: h(8), endedAt: h(11) }, // 60 мин в окне
          { startedAt: h(12), endedAt: h(13) }, // 60
          { startedAt: h(19), endedAt: null }, // идёт: до now = 19:30
          { startedAt: h(21), endedAt: h(22) }, // вне окна
        ],
        window,
        new Date(Date.UTC(2026, 11, 5, 19, 30)),
      ),
    ).toBe(150);
    expect(minutesText(45)).toBe("45 мин");
    expect(minutesText(307)).toBe("5 ч 07 мин");
  });
});

describe("дежурства: права", () => {
  const d = (permission: EmsRightsRequest["permission"], extra = {}) =>
    ({ permission, object: "duty", department: "PM", subjectId: "target", ...extra }) as EmsRightsRequest;

  it("отмечать своё и видеть текущих — любой сотрудник", () => {
    const a = who("pm");
    expect(can(a, { permission: "create", object: "duty", subjectId: a.discordId })).toBe(true);
    expect(can(a, { permission: "create", object: "duty", subjectId: "other" })).toBe(false);
    expect(can(a, { permission: "view", object: "duty" })).toBe(true);
  });

  it("история: HAD и ACD — все, HighStaff и инструктор — своего отдела", () => {
    expect(can(who("had"), d("view_all"))).toBe(true);
    expect(can(who("acd"), d("view_all"))).toBe(true);
    expect(can(who("pm", "hs"), d("view_all"))).toBe(true);
    expect(can(who("pm", "instr"), d("view_all"))).toBe(true);
    expect(can(who("psid", "hs"), d("view_all"))).toBe(false);
    expect(can(who("pm"), d("view_all"))).toBe(false);
  });

  it("исправить: HAD и HighStaff отдела; своё — никто", () => {
    expect(can(who("had"), d("override_decision"))).toBe(true);
    expect(can(who("pm", "hs"), d("override_decision"))).toBe(true);
    expect(can(who("pm", "instr"), d("override_decision"))).toBe(false);
    expect(can(who("acd"), d("override_decision"))).toBe(false);
    const had = who("had");
    expect(can(had, d("override_decision", { subjectId: had.discordId }))).toBe(false);
  });

  it("снять с дежурства (№117): руководство, HighStaff HAD и отдела; средний HAD и себя — нет", () => {
    expect(can(who("cd"), d("revoke"))).toBe(true);
    expect(can(who("acd"), d("revoke"))).toBe(true);
    expect(can(who("had", "hs"), d("revoke"))).toBe(true);
    expect(can(who("pm", "hs"), d("revoke"))).toBe(true);
    expect(can(who("had"), d("revoke"))).toBe(false);
    expect(can(who("psid", "hs"), d("revoke"))).toBe(false);
    expect(can(who("pm", "instr"), d("revoke"))).toBe(false);
    const hs = who("pm", "hs");
    expect(can(hs, d("revoke", { subjectId: hs.discordId }))).toBe(false);
  });

  it("причина снятия обязательна", () => {
    expect(checkDutyStop({ reason: "  АФК  " })).toEqual({ reason: "АФК" });
    expect(checkDutyStop({ reason: " " })).toMatch(/причин/);
    expect(checkDutyStop({ reason: "x".repeat(1000) })).toMatch(/не длиннее/);
  });
});

describe("квалификация «Терапевт»", () => {
  it("выдача: сотрудник из списка, ссылка — https или путь сайта; отзыв — с причиной", () => {
    const staff = new Set(["111"]);
    expect(checkQualificationGrant({ userId: "111", link: "/r/abc", comment: " ok " }, staff)).toEqual({
      userId: "111",
      link: "/r/abc",
      comment: "ok",
    });
    expect(checkQualificationGrant({ userId: "222" }, staff)).toMatch(/из списка/);
    expect(checkQualificationGrant({ userId: "111", link: "ftp://x" }, staff)).toMatch(/Ссылка/);
    expect(checkQualificationRevoke(" ")).toMatch(/причину/);
    expect(checkQualificationRevoke("Нарушение")).toEqual({ reason: "Нарушение" });
  });

  it("выдают и отзывают куратор PSID и CD/DCD; себе — нельзя; видят все сотрудники", () => {
    const q = (permission: EmsRightsRequest["permission"], subjectId = "target") =>
      ({ permission, object: "qualifications", subjectId }) as EmsRightsRequest;
    expect(can(who("psid", "curator"), q("assign"))).toBe(true);
    expect(can(who("cd"), q("revoke"))).toBe(true);
    expect(can(who("pm", "curator"), q("assign"))).toBe(false);
    expect(can(who("psid", "hs"), q("assign"))).toBe(false);
    expect(can(who("acd"), q("assign"))).toBe(false);
    const cur = who("psid", "curator");
    expect(can(cur, q("assign", cur.discordId))).toBe(false);
    expect(can(who("pm"), q("view"))).toBe(true);
    expect(can(who("psid", "curator"), q("configure"))).toBe(true);
  });

  it("заявления PSID рассматривает куратор PSID; заявления PM — нет", () => {
    const f = (department: string) =>
      ({ permission: "approve", object: "forms", department, authorId: "a" }) as EmsRightsRequest;
    expect(can(who("psid", "curator"), f("PSID"))).toBe(true);
    expect(can(who("psid", "curator"), f("PM"))).toBe(false);
    expect(can(who("psid", "hs"), f("PSID"))).toBe(false);
  });

  it("формы из Приложения А: заявление и отчёт отдела PSID", () => {
    expect(QUALIFICATION_FORM_PRESETS.map((p) => [p.slug, p.department])).toEqual([
      ["therapist-application", "PSID"],
      ["therapist-report", "PSID"],
    ]);
    expect(QUALIFICATION_FORM_PRESETS[0]!.schema.questions.map((q) => q.required)).toEqual([
      true,
      true,
      true,
    ]);
  });
});
