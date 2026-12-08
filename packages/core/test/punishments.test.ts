import { describe, expect, it } from "vitest";
import {
  canRequest,
  checkEvidence,
  checkPunishmentDraft,
  checkPunishmentRules,
  DEFAULT_PUNISHMENT_RULES,
  type EmsActor,
  type EmsRoleMapping,
  emsCan,
  FORM_MEDIA_KEY,
  isPunishmentOverdue,
  parsePunishmentRules,
  punishmentStep,
  punishmentSteps,
  punishmentTrack,
  recordTrack,
  resolveEmsActor,
  stepLabel,
  workoffNote,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `u${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });
const R = DEFAULT_PUNISHMENT_RULES;
const T = new Date("2026-12-04T10:00:00Z");

describe("взыскания", () => {
  it("ранговая категория: старший — HighStaff, руководство, ранг 10+; IN — только IN", () => {
    expect(punishmentTrack(who("pm"), 5)).toBe("PM");
    expect(punishmentTrack(who("in"), 2)).toBe("intern");
    expect(punishmentTrack(who("in", "pm"), 3)).toBe("PM");
    expect(punishmentTrack(who("pm", "hs"), 7)).toBe("senior");
    expect(punishmentTrack(who("acd"), null)).toBe("senior");
    expect(punishmentTrack(who("pm"), 10)).toBe("senior");
    expect(punishmentTrack(null, null)).toBe("ordinary");
    // Старая запись — по отделу взыскания.
    expect(recordTrack({ track: "ordinary", department: "HAD" })).toBe("HAD");
    expect(recordTrack({ track: "ordinary", department: "IN" })).toBe("intern");
    expect(recordTrack({ track: "ordinary", department: "" })).toBe("ordinary");
    expect(recordTrack({ track: "senior", department: "PM" })).toBe("senior");
  });

  it("ступень и срок: 1/3 и 2/3 со сроком 48 ч, 3/3 — увольнение без срока; старший 2/2 и 72 ч", () => {
    expect(punishmentStep("strict", "ordinary", 0, R, T)).toEqual({
      step: 1,
      limit: 3,
      final: false,
      dueAt: new Date("2026-12-06T10:00:00Z"),
    });
    expect(punishmentStep("strict", "ordinary", 1, R, T)?.step).toBe(2);
    expect(punishmentStep("strict", "ordinary", 2, R, T)).toEqual({
      step: 3,
      limit: 3,
      final: true,
      dueAt: null,
    });
    expect(punishmentStep("strict", "senior", 0, R, T)?.dueAt).toEqual(new Date("2026-12-07T10:00:00Z"));
    expect(punishmentStep("strict", "intern", 1, R, T)?.final).toBe(true);
    // «2/3» — два выговора подряд; предел уже на первом — второго нет.
    const steps = (track: "ordinary" | "intern", active: number) =>
      punishmentSteps("strict2", track, active, R, T).map((s) => [s.step, s.final]);
    expect(steps("ordinary", 0)).toEqual([
      [1, false],
      [2, false],
    ]);
    expect(steps("intern", 0)).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(steps("ordinary", 2)).toEqual([[3, true]]);
    expect(punishmentSteps("recert", "ordinary", 0, R, T)).toEqual([]);
    // Переаттестация и увольнение — вне счёта.
    expect(punishmentStep("recert", "ordinary", 2, R, T)).toBeNull();
    expect(punishmentStep("dismissal", "ordinary", 0, R, T)).toBeNull();
    expect(stepLabel({ step: 3, stepLimit: 3, final: true, track: "ordinary", department: "" }, R)).toBe(
      "3/3 · Увольнение",
    );
    expect(stepLabel({ step: 2, stepLimit: 2, final: true, track: "senior", department: "PM" }, R)).toBe(
      "2/2 · Снятие с должности",
    );
    expect(
      stepLabel({ step: null, stepLimit: null, final: false, track: "ordinary", department: "" }, R),
    ).toBeNull();
  });

  it("просрочка — только действующее со сроком", () => {
    const due = new Date("2026-12-06T10:00:00Z");
    expect(isPunishmentOverdue({ status: "active", dueAt: due }, new Date("2026-12-06T10:00:00Z"))).toBe(
      true,
    );
    expect(isPunishmentOverdue({ status: "active", dueAt: due }, new Date("2026-12-06T09:59:00Z"))).toBe(
      false,
    );
    expect(isPunishmentOverdue({ status: "worked_off", dueAt: due }, new Date("2027-01-01"))).toBe(false);
    expect(isPunishmentOverdue({ status: "active", dueAt: null }, new Date("2027-01-01"))).toBe(false);
  });

  it("настройки: проверка, обрезка ступеней отработки, испорченные — по умолчанию", () => {
    const ok = checkPunishmentRules({
      ...R,
      finalMeasure: { ...R.finalMeasure, PM: " Увольнение " },
      workoff: { ...R.workoff, PM: ["Выплата 5000", "Две выплаты", "лишнее", ""] },
    });
    expect(typeof ok).toBe("object");
    if (typeof ok === "string") return;
    expect(ok.workoff.PM).toEqual(["Выплата 5000", "Две выплаты"]);
    expect(ok.finalMeasure.PM).toBe("Увольнение");
    expect(workoffNote(ok, "PM", 2)).toBe("Две выплаты");
    expect(workoffNote(ok, "PM", 3)).toBeNull();
    expect(workoffNote(ok, "DI", 1)).toMatch(/отчётов/);
    // По умолчанию настройки проходят свою же проверку.
    expect(checkPunishmentRules(R)).toEqual(R);
    // Сохранённые до разделения по отделам: отделы — как обычный состав, HAD — по уставу.
    const old = parsePunishmentRules(
      JSON.stringify({
        limits: { ordinary: 4, intern: 2, senior: 2 },
        hours: { ordinary: 24, intern: 24, senior: 72 },
        finalMeasure: { ordinary: "Уволен", intern: "Уволен", senior: "Снятие" },
        workoff: ["Выплата"],
        note: "",
      }),
    );
    expect([old.limits.PM, old.hours.HAD, old.limits.HAD]).toEqual([4, 24, 2]);
    expect(old.finalMeasure.DI).toBe("Уволен");
    expect(old.workoff.ordinary).toEqual(["Выплата"]);
    expect(old.workoff.PM).toEqual(R.workoff.PM);
    expect(checkPunishmentRules({ ...ok, limits: { ...ok.limits, intern: 0 } })).toMatch(/предел/);
    expect(checkPunishmentRules({ ...ok, hours: { ...ok.hours, senior: 1.5 } })).toMatch(/срок/);
    expect(checkPunishmentRules({ ...ok, finalMeasure: { ...ok.finalMeasure, senior: "" } })).toMatch(/меру/);
    expect(parsePunishmentRules("{")).toEqual(R);
    expect(parsePunishmentRules(null)).toEqual(R);
  });

  it("проект: сотрудник из списка, отдел, вид, причина, доказательства", () => {
    const base = {
      subjectId: "186563271178977280",
      department: "PM",
      kind: "strict",
      articleId: 4,
      reason: " Опоздание ",
      evidence: { files: ["forms/0123456789abcdef01234567.jpg"], links: ["https://imgur.com/x"] },
    };
    const d = checkPunishmentDraft(base, FORM_MEDIA_KEY);
    expect(d).toMatchObject({
      subjectId: base.subjectId,
      reason: "Опоздание",
      articleId: 4,
      department: "PM",
    });
    expect(checkPunishmentDraft({ ...base, subjectId: null }, FORM_MEDIA_KEY)).toMatch(/сотрудника/);
    expect(checkPunishmentDraft({ ...base, subjectId: null, subjectName: "Ivan" }, FORM_MEDIA_KEY)).toMatch(
      /из списка/,
    );
    expect(checkPunishmentDraft({ ...base, department: "XX" }, FORM_MEDIA_KEY)).toMatch(/отдел/);
    expect(checkPunishmentDraft({ ...base, department: "" }, FORM_MEDIA_KEY)).toMatchObject({
      department: "",
    });
    expect(checkPunishmentDraft({ ...base, kind: "warning" }, FORM_MEDIA_KEY)).toMatch(/вид/);
    expect(checkPunishmentDraft({ ...base, reason: "" }, FORM_MEDIA_KEY)).toMatch(/причину/);
    expect(checkEvidence({ files: ["site/x.png"] }, FORM_MEDIA_KEY)).toMatch(/Файл/);
    expect(checkEvidence({ links: ["http://x.ru"] }, FORM_MEDIA_KEY)).toMatch(/https/);
  });

  it("отработка — только строгий не на пределе; обжаловать можно любое действующее", () => {
    expect(canRequest({ status: "active", kind: "strict", final: false }, "workoff")).toBeNull();
    expect(canRequest({ status: "active", kind: "strict", final: true }, "workoff")).toMatch(/пределе/);
    expect(canRequest({ status: "active", kind: "recert", final: false }, "workoff")).toMatch(/строгий/);
    expect(canRequest({ status: "active", kind: "strict", final: true }, "appeal")).toBeNull();
    expect(canRequest({ status: "worked_off", kind: "strict", final: false }, "appeal")).toMatch(
      /не действует/,
    );
  });

  it("права §7.4: проект — HAD и HighStaff своего отдела; выдача, одобрение, отмена — HighStaff HAD; ACD — нет", () => {
    const can = (
      a: EmsActor,
      permission: "create" | "assign" | "approve" | "revoke" | "review",
      department: "PM" | "DI" | null,
      extra = {},
    ) => emsCan(a, { permission, object: "punishments", department, ...extra }, []).allowed;
    const hadHs = who("had", "hs");
    const pmHs = who("pm", "hs");
    const had = who("had");
    expect(can(had, "create", "DI")).toBe(true);
    expect(can(had, "assign", "DI")).toBe(false);
    expect(can(pmHs, "create", "PM")).toBe(true);
    expect(can(pmHs, "create", "DI")).toBe(false);
    expect(can(pmHs, "approve", "PM")).toBe(false);
    expect(can(hadHs, "assign", "PM")).toBe(true);
    expect(can(hadHs, "revoke", "PM")).toBe(true);
    expect(can(hadHs, "approve", null)).toBe(true);
    expect(can(who("acd"), "approve", "PM")).toBe(false);
    expect(can(who("cd"), "assign", "PM")).toBe(true);
    // Обжалование не рассматривает автор взыскания, своё — никто.
    expect(can(hadHs, "review", "PM", { authorId: hadHs.discordId })).toBe(false);
    expect(can(hadHs, "review", "PM", { subjectId: hadHs.discordId })).toBe(false);
    expect(can(hadHs, "assign", "PM", { subjectId: hadHs.discordId })).toBe(false);
  });
});
