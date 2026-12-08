import { describe, expect, it } from "vitest";
import {
  checkExamResult,
  checkExamRules,
  checkExamSchedule,
  checkExamSignup,
  DEFAULT_EXAM_RULES,
  type EmsActor,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  type ExamRules,
  examOwner,
  examRulesScope,
  examStatusTitle,
  FORM_MEDIA_KEY,
  parseExamRules,
  resolveEmsActor,
  signupBlock,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "psid", siteRole: "department", department: "PSID" },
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

const RULES: ExamRules = {
  exams: [
    { id: "pmp", title: "ПМП" },
    { id: "calls", title: "Вызовы" },
  ],
  attempts: 2,
  note: "",
};
let n = 0;
const newId = () => `n${++n}`;

describe("экзамены: настройки", () => {
  it("ключи старых сохраняются, новым выдаются; пустое название и дубль — ошибка", () => {
    const r = checkExamRules(
      { exams: [{ id: "pmp", title: " ПМП " }, { title: "Таблетки" }], attempts: "3", note: "" },
      newId,
    );
    expect(r).toEqual({
      exams: [
        { id: "pmp", title: "ПМП" },
        { id: "n1", title: "Таблетки" },
      ],
      attempts: 3,
      note: "",
    });
    expect(checkExamRules({ exams: [{ title: "" }] }, newId)).toMatch(/название/);
    expect(checkExamRules({ exams: [{ title: "А" }, { title: "а" }] }, newId)).toMatch(/уже есть/);
    expect(checkExamRules({ exams: [], attempts: 0 }, newId)).toMatch(/Попыток/);
    expect(checkExamRules({ exams: [], attempts: "" }, newId)).toMatchObject({ attempts: null });
    // Испорченный ключ заменяется новым.
    expect(checkExamRules({ exams: [{ id: "BAD KEY", title: "X" }] }, newId)).toMatchObject({
      exams: [{ id: expect.stringMatching(/^n\d+$/) }],
    });
  });

  it("по умолчанию — пусто; испорченные — по умолчанию; область короче 8 знаков", () => {
    expect(parseExamRules(null)).toEqual(DEFAULT_EXAM_RULES);
    expect(parseExamRules("{")).toEqual(DEFAULT_EXAM_RULES);
    for (const d of ["PM", "PSID", "IN"] as const)
      expect(examRulesScope(d, "lecture").length).toBeLessThanOrEqual(8);
    expect(examRulesScope("IN")).not.toBe(examRulesScope("IN", "lecture"));
    expect(examOwner("IN")).toBe("DI");
    expect(examOwner("PSID")).toBe("PSID");
  });
});

describe("экзамены: запись", () => {
  const rulesOf = () => RULES;

  it("экзамен из списка отдела; пустой список и лекция не IN — нельзя", () => {
    expect(checkExamSignup({ department: "PM", examId: "pmp", note: " в 18 " }, rulesOf, [])).toEqual({
      department: "PM",
      kind: "exam",
      exam: { id: "pmp", title: "ПМП" },
      note: "в 18",
    });
    expect(checkExamSignup({ department: "PM", examId: "nope" }, rulesOf, [])).toMatch(/из списка/);
    expect(checkExamSignup({ department: "PM", examId: "pmp" }, () => DEFAULT_EXAM_RULES, [])).toMatch(
      /пуст/,
    );
    expect(checkExamSignup({ department: "PM", kind: "lecture", examId: "pmp" }, rulesOf, [])).toMatch(
      /только у IN/,
    );
    expect(checkExamSignup({ department: "IN", kind: "lecture", examId: "pmp" }, rulesOf, [])).toMatchObject({
      kind: "lecture",
    });
    expect(checkExamSignup({ department: "HAD", examId: "pmp" }, rulesOf, [])).toMatch(/отдел/);
  });

  it("повтор: открытая запись, сданный экзамен, предел неудачных попыток; лекции — без предела", () => {
    const h = (status: string, kind = "exam", examKey = "pmp") => ({ kind, examKey, status });
    expect(signupBlock("exam", "pmp", RULES, [h("pending")])).toMatch(/уже записаны/);
    expect(signupBlock("exam", "pmp", RULES, [h("passed")])).toMatch(/уже сдан/);
    expect(signupBlock("exam", "pmp", RULES, [h("failed")])).toBeNull();
    expect(signupBlock("exam", "pmp", RULES, [h("failed"), h("failed")])).toMatch(/Попытки закончились/);
    expect(signupBlock("exam", "pmp", { ...RULES, attempts: null }, [h("failed"), h("failed")])).toBeNull();
    expect(signupBlock("exam", "calls", RULES, [h("failed"), h("failed")])).toBeNull();
    expect(signupBlock("exam", "pmp", RULES, [h("cancelled"), h("cancelled"), h("cancelled")])).toBeNull();
    expect(signupBlock("lecture", "pmp", RULES, [h("failed", "lecture"), h("failed", "lecture")])).toBeNull();
    expect(signupBlock("lecture", "pmp", RULES, [h("scheduled", "lecture")])).toMatch(/лекцию/);
    expect(signupBlock("lecture", "pmp", RULES, [h("passed")])).toBeNull();
  });
});

describe("экзамены: назначение и результат", () => {
  const now = new Date("2026-12-05T12:00:00Z"); // 15:00 МСК
  const voices = new Set(["123456789012345678"]);

  it("время МСК не в прошлом и не дальше 30 дней, канал — из списка", () => {
    expect(
      checkExamSchedule({ scheduledAt: "2026-12-05T18:00", channelId: "123456789012345678" }, voices, now),
    ).toEqual({ scheduledAt: new Date("2026-12-05T15:00:00Z"), channelId: "123456789012345678" });
    expect(
      checkExamSchedule({ scheduledAt: "2026-12-05T14:00", channelId: "123456789012345678" }, voices, now),
    ).toMatch(/прошло/);
    expect(
      checkExamSchedule({ scheduledAt: "2027-02-01T18:00", channelId: "123456789012345678" }, voices, now),
    ).toMatch(/30 дней/);
    expect(
      checkExamSchedule({ scheduledAt: "2026-12-05T18:00", channelId: "999999999999999999" }, voices, now),
    ).toMatch(/канал/);
    expect(checkExamSchedule({ channelId: "123456789012345678" }, voices, now)).toMatch(/дату/);
  });

  it("«Не сдан» — с комментарием; доказательства необязательны, но проверяются", () => {
    expect(checkExamResult({ passed: true }, FORM_MEDIA_KEY)).toEqual({
      passed: true,
      comment: "",
      evidence: { files: [], links: [] },
    });
    expect(checkExamResult({ passed: false, comment: " " }, FORM_MEDIA_KEY)).toMatch(/почему/);
    expect(checkExamResult({ passed: false, comment: "Не знал ПМП" }, FORM_MEDIA_KEY)).toMatchObject({
      passed: false,
    });
    expect(checkExamResult({}, FORM_MEDIA_KEY)).toMatch(/результат/);
    expect(checkExamResult({ passed: true, evidence: { links: ["http://x"] } }, FORM_MEDIA_KEY)).toMatch(
      /https/,
    );
    expect(checkExamResult({ passed: true, evidence: { files: ["../etc"] } }, FORM_MEDIA_KEY)).toMatch(
      /Файл/,
    );
  });

  it("названия статусов: у лекции — был / не был", () => {
    expect(examStatusTitle("exam", "passed")).toBe("Сдан");
    expect(examStatusTitle("lecture", "passed")).toBe("Был");
    expect(examStatusTitle("lecture", "failed")).toBe("Не был");
    expect(examStatusTitle("exam", "scheduled")).toBe("Назначен");
  });
});

describe("экзамены: права", () => {
  const ex = (permission: EmsRightsRequest["permission"], department: string, extra = {}) =>
    ({ permission, object: "exams", department, subjectId: "target", ...extra }) as EmsRightsRequest;

  it("карточку открывает любой сотрудник; записаться — сам за себя", () => {
    const a = who("pm");
    expect(can(a, ex("view", "IN"))).toBe(true);
    expect(can(a, { permission: "create", object: "exams", subjectId: a.discordId })).toBe(true);
    expect(can(a, { permission: "create", object: "exams", subjectId: "other" })).toBe(false);
  });

  it("PM и PSID: инструкторы и HighStaff отдела, ACD; обычный сотрудник отдела — нет", () => {
    expect(can(who("pm", "instr"), ex("review", "PM"))).toBe(true);
    expect(can(who("pm", "hs"), ex("review", "PM"))).toBe(true);
    expect(can(who("acd"), ex("review", "PSID"))).toBe(true);
    expect(can(who("cd"), ex("review", "PSID"))).toBe(true);
    expect(can(who("pm"), ex("review", "PM"))).toBe(false);
    expect(can(who("pm", "instr"), ex("review", "PSID"))).toBe(false);
  });

  it("IN ведёт DI: любой DI, инструкторы и HighStaff DI; IN и инструктор PM — нет", () => {
    expect(can(who("di"), ex("review", "IN"))).toBe(true);
    expect(can(who("di", "hs"), ex("review", "IN"))).toBe(true);
    expect(can(who("in"), ex("review", "IN"))).toBe(false);
    expect(can(who("pm", "instr"), ex("review", "IN"))).toBe(false);
    // Обычный DI экзамены PM не принимает.
    expect(can(who("di"), ex("review", "PM"))).toBe(false);
  });

  it("свой экзамен не принимает никто, даже CD", () => {
    const cd = who("cd");
    expect(emsCan(cd, ex("review", "PM", { subjectId: cd.discordId }))).toMatchObject({
      allowed: false,
      by: "hard",
    });
    const di = who("di");
    expect(can(di, ex("review", "IN", { subjectId: di.discordId }))).toBe(false);
  });

  it("снять чужого экзаменатора — HighStaff отдела-владельца и ACD; обычный DI — нет", () => {
    expect(can(who("di", "hs"), ex("revoke", "IN"))).toBe(true);
    expect(can(who("acd"), ex("revoke", "PM"))).toBe(true);
    expect(can(who("di"), ex("revoke", "IN"))).toBe(false);
    expect(can(who("pm", "instr"), ex("revoke", "PM"))).toBe(false);
  });

  it("список экзаменов правит куратор: PM — куратор PM, IN — куратор DI", () => {
    expect(can(who("pm", "curator"), ex("configure", "PM"))).toBe(true);
    expect(can(who("di", "curator"), ex("configure", "IN"))).toBe(true);
    expect(can(who("in", "curator"), ex("configure", "IN"))).toBe(false);
    expect(can(who("pm", "hs"), ex("configure", "PM"))).toBe(false);
    expect(can(who("cd"), ex("configure", "PSID"))).toBe(true);
  });
});
