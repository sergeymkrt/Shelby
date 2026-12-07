import { describe, expect, it } from "vitest";
import {
  absenceDays,
  absencePhase,
  absenceSlotsOf,
  absenceStage,
  checkAbsenceDraft,
  checkAbsenceRules,
  checkExtension,
  daysText,
  DEFAULT_ABSENCE_RULES,
  isLongBreak,
  needsStagedApproval,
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

describe("отсутствия: сколько дней", () => {
  it("неполные сутки — день", () => {
    const days = (ms: number) => absenceDays({ startsAt: NOW, endsAt: new Date(NOW.getTime() + ms) });
    expect(days(3_600_000)).toBe(1);
    expect(days(86_400_000)).toBe(1);
    expect(days(86_400_001)).toBe(2);
    expect(days(-1)).toBe(0);
  });
  it("склонение", () => {
    expect([1, 2, 5, 11, 14, 21, 112].map(daysText)).toEqual([
      "1 день",
      "2 дня",
      "5 дней",
      "11 дней",
      "14 дней",
      "21 день",
      "112 дней",
    ]);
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

  it("перерыв: от часа — доказательства и HAD, больше двух часов нельзя", () => {
    const at = { kind: "break", startsAt: "2026-12-04T13:00" };
    const draft = (minutes: number, files: string[] = [SHOT]) =>
      checkAbsenceDraft({ ...at, minutes, files }, rules, KEY, NOW);
    const long = (minutes: number) =>
      isLongBreak({ kind: "break", startsAt: NOW, endsAt: new Date(NOW.getTime() + minutes * 60_000) });
    expect([59, 60, 120].map(long)).toEqual([false, true, true]);
    expect(draft(60, [])).toBe("Прикрепите доказательства работы.");
    expect(draft(120)).toMatchObject({ kind: "break" });
    expect(draft(121)).toMatch(/не дольше 120/);
    expect(
      checkAbsenceDraft({ ...at, minutes: 60, files: [SHOT] }, { ...rules, breakMaxMinutes: 45 }, KEY, NOW),
    ).toMatch(/не дольше 45/);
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

  it("согласования по очереди нужны только отпуску HighStaff", () => {
    expect(needsStagedApproval({ highStaff: true }, "ic")).toBe(true);
    expect(needsStagedApproval({ highStaff: true }, "break")).toBe(false);
    expect(needsStagedApproval({ highStaff: false }, "ooc")).toBe(false);
  });

  it("кто какое согласование даёт", () => {
    expect(absenceSlotsOf(actor("e", "hs", "had"), ["PM"])).toEqual([]);
    expect(absenceSlotsOf(actor("e", "pm", "cur"), ["PM"])).toEqual(["curator"]);
    expect(absenceSlotsOf(actor("e", "pm", "cur"), ["DI"])).toEqual([]);
    expect(absenceSlotsOf(actor("e", "cd"), ["PM"])).toEqual(["chief"]);
  });

  it("сначала куратор, потом CD/DCD; без куратора — сразу CD/DCD", () => {
    expect(absenceStage([], true)).toBe("curator");
    expect(absenceStage(["chief"], true)).toBe("curator");
    expect(absenceStage(["curator"], true)).toBe("chief");
    expect(absenceStage([], false)).toBe("chief");
  });
});
