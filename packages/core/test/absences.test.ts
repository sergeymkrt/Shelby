import { describe, expect, it } from "vitest";
import {
  absencePhase,
  absenceSlotsOf,
  checkAbsenceDraft,
  checkAbsenceRules,
  checkExtension,
  DEFAULT_ABSENCE_RULES,
  needsTripleApproval,
  nextSlot,
  parseAbsenceRules,
  parseMskLocal,
  resolveEmsActor,
  toMskLocal,
} from "../src/site";

const KEY = /^forms\/[a-f0-9]{24}\.(jpg|png|webp)$/;
const SHOT = "forms/0123456789abcdef01234567.png";
const NOW = new Date("2026-12-04T10:00:00.000Z"); // 13:00 МСК

describe("отсутствия: время МСК", () => {
  it("поле формы — МСК, туда и обратно", () => {
    expect(parseMskLocal("2026-12-04T13:00")).toEqual(NOW);
    expect(toMskLocal(NOW)).toBe("2026-12-04T13:00");
    expect(parseMskLocal("2026-12-04")).toBeNull();
    expect(parseMskLocal(5)).toBeNull();
  });
});

describe("отсутствия: заявка", () => {
  const rules = DEFAULT_ABSENCE_RULES;
  it("перерыв: минуты или от–до, нужен скриншот", () => {
    const d = checkAbsenceDraft(
      { kind: "break", startsAt: "2026-12-04T13:00", minutes: 30, files: [SHOT] },
      rules,
      KEY,
      NOW,
    );
    expect(d).toMatchObject({ kind: "break", endsAt: new Date(NOW.getTime() + 30 * 60_000) });
    expect(
      checkAbsenceDraft({ kind: "break", startsAt: "2026-12-04T13:00", minutes: 30 }, rules, KEY, NOW),
    ).toBe("Прикрепите скриншот игрового планшета.");
    expect(
      checkAbsenceDraft(
        { kind: "break", startsAt: "2026-12-04T13:00", endsAt: "2026-12-04T13:45", files: [SHOT] },
        rules,
        KEY,
        NOW,
      ),
    ).toMatchObject({ endsAt: new Date(NOW.getTime() + 45 * 60_000) });
    expect(
      checkAbsenceDraft(
        { kind: "break", startsAt: "2026-12-04T13:00", minutes: 30, files: ["evil/x.png"] },
        rules,
        KEY,
        NOW,
      ),
    ).toMatch(/загрузите/);
  });

  it("отпуск: причина, конец позже начала, не в прошлом, лимит из настроек", () => {
    const leave = { kind: "ic", startsAt: "2026-12-05T10:00", endsAt: "2026-12-08T10:00", reason: "Дела" };
    expect(checkAbsenceDraft(leave, rules, KEY, NOW)).toMatchObject({
      kind: "ic",
      reason: "Дела",
      files: [],
    });
    expect(checkAbsenceDraft({ ...leave, reason: " " }, rules, KEY, NOW)).toBe("Напишите причину.");
    expect(checkAbsenceDraft({ ...leave, endsAt: "2026-12-05T09:00" }, rules, KEY, NOW)).toMatch(
      /позже начала/,
    );
    expect(checkAbsenceDraft({ ...leave, startsAt: "2026-12-03T10:00" }, rules, KEY, NOW)).toBe(
      "Начало уже прошло.",
    );
    expect(checkAbsenceDraft(leave, { ...rules, icMaxDays: 2 }, KEY, NOW)).toMatch(/настройкой/);
    expect(checkAbsenceDraft({ ...leave, kind: "ooc" }, { ...rules, icMaxDays: 2 }, KEY, NOW)).toMatchObject({
      kind: "ooc",
    });
    expect(checkAbsenceDraft({ ...leave, kind: "trip" }, rules, KEY, NOW)).toBe("Выберите вид отсутствия.");
  });
});

describe("отсутствия: фаза, продление, настройки", () => {
  const a = { status: "approved", startsAt: NOW, endsAt: new Date(NOW.getTime() + 3_600_000), kind: "break" };
  it("фаза одобренного — по времени", () => {
    expect(absencePhase(a, new Date(NOW.getTime() - 1))).toBe("upcoming");
    expect(absencePhase(a, NOW)).toBe("active");
    expect(absencePhase(a, a.endsAt)).toBe("finished");
    expect(absencePhase({ ...a, status: "pending" }, NOW)).toBe("pending");
  });

  it("продление: позже прежнего и в пределах максимума", () => {
    const rules = { ...DEFAULT_ABSENCE_RULES, breakMaxMinutes: 90 };
    expect(checkExtension(a, new Date(NOW.getTime() + 80 * 60_000), rules, NOW)).toBeNull();
    expect(checkExtension(a, new Date(NOW.getTime() + 100 * 60_000), rules, NOW)).toMatch(/максимума/);
    expect(checkExtension(a, new Date(NOW.getTime() + 30 * 60_000), rules, NOW)).toMatch(/позже прежнего/);
    expect(checkExtension(a, new Date(NOW.getTime() + 80 * 60_000), rules, a.endsAt)).toMatch(/действующее/);
  });

  it("настройки: варианты сортируются, пустое — без ограничения, мусор — по умолчанию", () => {
    expect(
      checkAbsenceRules({ breakPresets: [60, 15, 15], breakMaxMinutes: "", icMaxDays: "14", note: " x " }),
    ).toEqual({ breakPresets: [15, 60], breakMaxMinutes: null, icMaxDays: 14, oocMaxDays: null, note: "x" });
    expect(checkAbsenceRules({ breakPresets: [120], breakMaxMinutes: 60 })).toMatch(/длиннее/);
    expect(checkAbsenceRules({ breakPresets: [0] })).toMatch(/минуты/);
    expect(parseAbsenceRules("{bad")).toEqual(DEFAULT_ABSENCE_RULES);
  });
});

describe("отсутствия: отпуск HighStaff", () => {
  const map = [
    { discordRoleId: "e", siteRole: "employee" as const, department: null },
    { discordRoleId: "hs", siteRole: "high_staff" as const, department: null },
    { discordRoleId: "had", siteRole: "department" as const, department: "HAD" as const },
    { discordRoleId: "pm", siteRole: "department" as const, department: "PM" as const },
    { discordRoleId: "cur", siteRole: "curator" as const, department: "PM" as const },
    { discordRoleId: "cd", siteRole: "cd" as const, department: null },
  ];
  const actor = (...roleIds: string[]) => resolveEmsActor({ discordId: "1", roleIds, mappings: map });

  it("три согласования нужны только отпуску HighStaff", () => {
    expect(needsTripleApproval({ highStaff: true }, "ic")).toBe(true);
    expect(needsTripleApproval({ highStaff: true }, "break")).toBe(false);
    expect(needsTripleApproval({ highStaff: false }, "ooc")).toBe(false);
  });

  it("кто какое согласование даёт", () => {
    expect(absenceSlotsOf(actor("e", "hs", "had"), ["PM"])).toEqual(["had"]);
    expect(absenceSlotsOf(actor("e", "pm", "cur"), ["PM"])).toEqual(["curator"]);
    expect(absenceSlotsOf(actor("e", "pm", "cur"), ["DI"])).toEqual([]);
    expect(absenceSlotsOf(actor("e", "cd"), ["PM"])).toEqual(["chief"]);
    expect(nextSlot(["had", "chief"], ["had"])).toBe("chief");
    expect(nextSlot(["had"], ["had"])).toBeNull();
  });
});
