import { describe, expect, it } from "vitest";
import {
  absenceDays,
  absencePhase,
  absenceRoute,
  checkAbsenceDraft,
  checkAbsenceRules,
  checkExtension,
  daysText,
  breakOptions,
  DEFAULT_ABSENCE_RULES,
  isLongBreak,
  givesAbsenceSlot,
  nextAbsenceSlot,
  wantsCurator,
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
    expect(breakOptions(DEFAULT_ABSENCE_RULES)).toEqual([15, 30, 60, 90, 120]);
    expect(breakOptions({ ...DEFAULT_ABSENCE_RULES, breakMaxMinutes: 90 })).toEqual([15, 30, 60, 90]);
    expect(breakOptions({ ...DEFAULT_ABSENCE_RULES, breakPresets: [], breakMaxMinutes: 45 })).toEqual([45]);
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
    { discordRoleId: "acd", siteRole: "acd" as const, department: null },
    { discordRoleId: "head", siteRole: "head" as const, department: null },
    { discordRoleId: "ins", siteRole: "instructor" as const, department: null },
  ];
  const actor = (...roleIds: string[]) => resolveEmsActor({ discordId: "1", roleIds, mappings: map });

  const all = () => true;

  it("№96: кто согласует — по должности автора", () => {
    expect(absenceRoute(actor("e", "pm"), all)).toEqual(["had"]);
    expect(absenceRoute(actor("e", "had"), all)).toEqual(["had_sr"]);
    expect(absenceRoute(actor("e", "had", "ins"), all)).toEqual(["had_dep"]);
    expect(absenceRoute(actor("e", "pm", "ins"), all)).toEqual(["dept", "had"]);
    expect(absenceRoute(actor("e", "pm", "head"), all)).toEqual(["curator", "chief"]);
    expect(absenceRoute(actor("e", "pm", "hs"), all)).toEqual(["curator", "chief"]);
    expect(absenceRoute(actor("e", "pm", "cur"), all)).toEqual(["chief"]);
    expect(absenceRoute(actor("e", "acd"), all)).toEqual(["chief"]);
    // Некому согласовать — этап пропускается.
    expect(absenceRoute(actor("e", "pm", "head"), () => false)).toEqual(["chief"]);
    expect(absenceRoute(actor("e", "had"), () => false)).toEqual(["chief"]);
    expect(wantsCurator(actor("e", "pm", "head"))).toBe(true);
    expect(wantsCurator(actor("e", "pm", "cur"))).toBe(false);
  });

  it("кто какое согласование даёт", () => {
    expect(givesAbsenceSlot(actor("e", "had"), "had", "PM")).toBe(true);
    expect(givesAbsenceSlot(actor("e", "had"), "had_sr", "HAD")).toBe(false);
    expect(givesAbsenceSlot(actor("e", "had", "ins"), "had_sr", "HAD")).toBe(true);
    expect(givesAbsenceSlot(actor("e", "had", "ins"), "had_dep", "HAD")).toBe(false);
    expect(givesAbsenceSlot(actor("e", "had", "head"), "had_dep", "HAD")).toBe(true);
    expect(givesAbsenceSlot(actor("e", "pm", "head"), "dept", "PM")).toBe(true);
    expect(givesAbsenceSlot(actor("e", "pm", "head"), "dept", "DI")).toBe(false);
    expect(givesAbsenceSlot(actor("e", "pm", "cur"), "curator", "PM")).toBe(true);
    expect(givesAbsenceSlot(actor("e", "cd"), "chief", "PM")).toBe(true);
  });

  it("этапы — по порядку", () => {
    expect(nextAbsenceSlot(["curator", "chief"], [])).toBe("curator");
    expect(nextAbsenceSlot(["curator", "chief"], ["curator"])).toBe("chief");
    expect(nextAbsenceSlot(["curator", "chief"], ["curator", "chief"])).toBeNull();
  });
});
