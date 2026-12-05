import { describe, expect, it } from "vitest";
import {
  applyPremiumOverrides,
  autoPremiums,
  checkHonor,
  checkPremiumOverride,
  checkPremiumPlaces,
  checkServiceWeeks,
  type EmsActor,
  type EmsDepartment,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  FORM_MEDIA_KEY,
  honorEditable,
  type PremiumPerson,
  premiumLine,
  rankRating,
  resolveEmsActor,
  serviceWeeks,
  sinceForWeeks,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({
    discordId: `2000000000000${String(++seq).padStart(5, "0")}`,
    roleIds: ["ems", ...roles],
    mappings: MAP,
  });
const can = (a: EmsActor, r: Partial<EmsRightsRequest>) =>
  emsCan(a, { object: "ratings", permission: "view", ...r } as EmsRightsRequest).allowed;

describe("рейтинг: места", () => {
  it("равные баллы — общее место, без недельника — без места внизу", () => {
    const r = rankRating([
      { userId: "a", points: 10, actions: 5 },
      { userId: "n", points: null, actions: 0 },
      { userId: "b", points: 12, actions: 6 },
      { userId: "c", points: 10, actions: 4 },
      { userId: "d", points: 3, actions: 1 },
      { userId: "z", points: 0, actions: 0 },
    ]);
    expect(r.map((x) => [x.userId, x.place])).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
      ["d", 4],
      ["z", 5],
      ["n", null],
    ]);
  });
});

describe("премии", () => {
  const person = (userId: string, p: Partial<PremiumPerson> = {}): PremiumPerson => ({
    userId,
    leadership: false,
    highStaff: false,
    departments: ["PM"],
    weeklyApproved: false,
    prevFirst: false,
    ...p,
  });
  const pm = rankRating([
    { userId: "p1", points: 20, actions: 10 },
    { userId: "p2", points: 15, actions: 8 },
    { userId: "p3", points: 15, actions: 7 },
    { userId: "p4", points: 9, actions: 3 },
    { userId: "hs", points: 30, actions: 12 },
    { userId: "zero", points: 0, actions: 0 },
  ]);
  const had = rankRating([{ userId: "h1", points: 5, actions: 2 }]);
  const people = [
    person("cd", { leadership: true, departments: [] }),
    person("hs", { highStaff: true, weeklyApproved: true }),
    person("hs2", { highStaff: true, departments: ["HAD"], prevFirst: true }),
    person("hs3", { highStaff: true }),
    ...["p1", "p2", "p3", "p4", "zero"].map((id) => person(id)),
    person("h1", { departments: ["HAD"] }),
  ];
  const ratings = new Map<EmsDepartment, typeof pm>([
    ["PM", pm],
    ["HAD", had],
  ]);

  it("руководство всегда, HighStaff — по недельнику или первому месту, остальные — в пределах мест отдела", () => {
    const { picks, ties } = autoPremiums(people, ratings, { PM: 1, HAD: 2 });
    expect(picks.map((p) => [p.userId, p.category, p.note])).toEqual([
      ["cd", "leadership", "всегда"],
      ["hs", "highstaff", "недельник принят"],
      ["hs2", "highstaff", "1 место прошлой недели"],
      ["p1", "department", "PM, 2 место"],
      ["h1", "department", "HAD, 1 место"],
    ]);
    expect(ties).toEqual([]);
  });

  it("ничья на границе мест — не решается сама", () => {
    const { picks, ties } = autoPremiums(people, ratings, { PM: 2 });
    expect(picks.filter((p) => p.category === "department").map((p) => p.userId)).toEqual(["p1"]);
    expect(ties).toEqual([{ department: "PM", place: 3, left: 1, userIds: ["p2", "p3"] }]);
    // Мест хватает на всю группу — берутся все; ноль баллов не премируется.
    const wide = autoPremiums(people, ratings, { PM: 10 });
    expect(wide.picks.filter((p) => p.category === "department").map((p) => p.userId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
  });

  it("ручные исключения: убрать и добавить с причиной", () => {
    const { picks } = autoPremiums(people, ratings, { PM: 1 });
    const final = applyPremiumOverrides(picks, [
      { userId: "p1", action: "remove", reason: "взыскание" },
      { userId: "p2", action: "add", reason: "ничья, решили" },
      { userId: "cd", action: "add", reason: "уже есть" },
    ]);
    expect(final.map((p) => [p.userId, p.category])).toEqual([
      ["cd", "leadership"],
      ["hs", "highstaff"],
      ["hs2", "highstaff"],
      ["p2", "manual"],
    ]);
  });

  it("ввод: места, исключение, недели", () => {
    expect(checkPremiumPlaces({ PM: "3", HAD: 0, DI: "" })).toEqual({ PM: 3 });
    expect(checkPremiumPlaces({ PM: -1 })).toMatch(/от 0 до 50/);
    expect(checkPremiumPlaces({ PM: 1.5 })).toMatch(/целое/);
    const staff = new Set(["p1"]);
    expect(checkPremiumOverride({ userId: "p1", action: "add", reason: " за ивент " }, staff)).toEqual({
      userId: "p1",
      action: "add",
      reason: "за ивент",
    });
    expect(checkPremiumOverride({ userId: "x", action: "add", reason: "r" }, staff)).toMatch(/из списка/);
    expect(checkPremiumOverride({ userId: "p1", action: "add", reason: "" }, staff)).toMatch(/причину/);
    expect(checkServiceWeeks("12")).toBe(12);
    expect(checkServiceWeeks("-1")).toMatch(/целое/);
  });

  it("недели во фракции и строка экспорта", () => {
    const at = new Date("2026-12-07T00:00:00Z");
    expect(serviceWeeks(new Date("2026-11-23T00:00:01Z"), at)).toBe(1);
    expect(serviceWeeks(null, at)).toBeNull();
    // Задали 10 недель — через неделю 11.
    const since = sinceForWeeks(10, at);
    expect(serviceWeeks(since, at)).toBe(10);
    expect(serviceWeeks(since, new Date(at.getTime() + 7 * 86_400_000))).toBe(11);
    expect(premiumLine({ name: "Томас Шелби", staticId: "12345", rank: 7, weeks: 11 })).toBe(
      "Томас Шелби;12345;7;11",
    );
    expect(premiumLine({ name: "А;Б\nВ", staticId: null, rank: null, weeks: null })).toBe("А Б В;;;");
  });
});

describe("доска почёта", () => {
  const cand = (d: EmsDepartment) => new Set(d === "PM" ? ["p1"] : []);
  it("сотрудник из рейтинга отдела, описание обязательно, фото — ключ бакета", () => {
    expect(
      checkHonor({ department: "PM", userId: "p1", description: " Лучший " }, cand, FORM_MEDIA_KEY),
    ).toEqual({
      department: "PM",
      userId: "p1",
      description: "Лучший",
      photo: null,
    });
    expect(checkHonor({ department: "HAD", userId: "p1", description: "x" }, cand, FORM_MEDIA_KEY)).toMatch(
      /рейтинга/,
    );
    expect(checkHonor({ department: "PM", userId: "p1", description: "" }, cand, FORM_MEDIA_KEY)).toMatch(
      /описание/,
    );
    const key = `forms/${"a".repeat(24)}.jpg`;
    expect(
      checkHonor({ department: "PM", userId: "p1", description: "x", photo: key }, cand, FORM_MEDIA_KEY),
    ).toMatchObject({
      photo: key,
    });
    expect(
      checkHonor(
        { department: "PM", userId: "p1", description: "x", photo: `forms/${"a".repeat(24)}.mp4` },
        cand,
        FORM_MEDIA_KEY,
      ),
    ).toMatch(/Фото/);
  });
  it("выбор недели правится до конца следующей недели", () => {
    const end = new Date("2026-12-06T21:00:00Z");
    expect(honorEditable(end, new Date("2026-12-13T20:59:00Z"))).toBe(true);
    expect(honorEditable(end, new Date("2026-12-13T21:00:00Z"))).toBe(false);
  });
});

describe("права (ratings)", () => {
  it("рейтинг отдела: его сотрудники и старший состав", () => {
    const d = { department: "PM" as const };
    expect(can(who("pm"), d)).toBe(true);
    expect(can(who("had"), d)).toBe(false);
    expect(can(who("had", "hs"), d)).toBe(true);
    expect(can(who("had", "curator"), d)).toBe(false);
    expect(can(who("pm", "curator"), d)).toBe(true);
    expect(can(who("acd"), d)).toBe(true);
  });
  it("премии — руководство; доска почёта — куратор отдела и CD/DCD", () => {
    for (const permission of ["configure", "approve", "export"] as const) {
      expect(can(who("acd"), { permission })).toBe(true);
      expect(can(who("pm", "hs"), { permission })).toBe(false);
      expect(can(who("pm", "curator"), { permission })).toBe(false);
    }
    expect(can(who("pm", "curator"), { permission: "publish", department: "PM" })).toBe(true);
    expect(can(who("pm", "curator"), { permission: "publish", department: "HAD" })).toBe(false);
    expect(can(who("pm", "hs"), { permission: "publish", department: "PM" })).toBe(false);
    expect(can(who("cd"), { permission: "publish", department: "HAD" })).toBe(true);
    expect(can(who("acd"), { permission: "publish", department: "HAD" })).toBe(false);
  });
});
