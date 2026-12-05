import { describe, expect, it } from "vitest";
import {
  calendarRange,
  checkCalendarDecision,
  checkCalendarEvent,
  type EmsActor,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  mskDateKey,
  nextOccurrence,
  occurrencesOf,
  parseMskDate,
  resolveEmsActor,
  shiftAnchor,
  weeklyWindowsIn,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "psid", siteRole: "department", department: "PSID" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({
    discordId: `1000000000000${String(++seq).padStart(5, "0")}`,
    roleIds: ["ems", ...roles],
    mappings: MAP,
  });
const guestish = resolveEmsActor({ discordId: "199999999999999999", roleIds: [], mappings: MAP });
const can = (a: EmsActor, r: Partial<EmsRightsRequest>) =>
  emsCan(a, { object: "events", permission: "view", ...r } as EmsRightsRequest).allowed;

// Суббота 2026-12-05 15:00 МСК.
const NOW = new Date("2026-12-05T12:00:00Z");

describe("календарь: время", () => {
  it("даты МСК", () => {
    expect(parseMskDate("2026-12-05")?.toISOString()).toBe("2026-12-04T21:00:00.000Z");
    expect(parseMskDate("2026-02-30")).toBeNull();
    expect(parseMskDate("5.12.2026")).toBeNull();
    expect(mskDateKey(new Date("2026-12-04T21:30:00Z"))).toBe("2026-12-05");
  });

  it("месяц — недели с понедельника, неделя — ПН–ВС, день — сутки", () => {
    const m = calendarRange("month", NOW);
    expect(m.from.toISOString()).toBe("2026-11-29T21:00:00.000Z"); // ПН 30.11
    expect(m.to.toISOString()).toBe("2027-01-03T21:00:00.000Z"); // ПН 04.01
    expect(m.days).toHaveLength(35);
    const w = calendarRange("week", NOW);
    expect([w.from.toISOString(), w.days.length]).toEqual(["2026-11-29T21:00:00.000Z", 7]);
    const d = calendarRange("day", NOW);
    expect([d.from.toISOString(), d.to.toISOString()]).toEqual([
      "2026-12-04T21:00:00.000Z",
      "2026-12-05T21:00:00.000Z",
    ]);
    expect(mskDateKey(shiftAnchor("month", NOW, 1))).toBe("2027-01-01");
    expect(mskDateKey(shiftAnchor("week", NOW, -1))).toBe("2026-11-28");
    expect(mskDateKey(shiftAnchor("day", NOW, 1))).toBe("2026-12-06");
  });

  it("окна недельников — ЧТ 00:00 … СБ 23:59 МСК", () => {
    const w = weeklyWindowsIn(new Date("2026-11-29T21:00:00Z"), new Date("2026-12-13T21:00:00Z"));
    expect(w.map((x) => [x.start.toISOString(), x.end.toISOString()])).toEqual([
      ["2026-12-02T21:00:00.000Z", "2026-12-05T21:00:00.000Z"],
      ["2026-12-09T21:00:00.000Z", "2026-12-12T21:00:00.000Z"],
    ]);
  });

  it("повтор каждую неделю до даты; без повтора — один раз", () => {
    const e = {
      startsAt: new Date("2026-12-02T16:00:00Z"),
      endsAt: new Date("2026-12-02T17:00:00Z"),
      repeatWeekly: true,
      repeatUntil: new Date("2026-12-16T20:59:00Z"),
    };
    const all = occurrencesOf(e, new Date("2026-11-01T00:00:00Z"), new Date("2027-02-01T00:00:00Z"));
    expect(all.map((o) => mskDateKey(o.start))).toEqual(["2026-12-02", "2026-12-09", "2026-12-16"]);
    // Период посреди повторов: только пересекающие.
    expect(
      occurrencesOf(e, new Date("2026-12-09T16:30:00Z"), new Date("2026-12-10T00:00:00Z")).map((o) =>
        mskDateKey(o.start),
      ),
    ).toEqual(["2026-12-09"]);
    expect(nextOccurrence(e, new Date("2026-12-03T00:00:00Z"))?.start.toISOString()).toBe(
      "2026-12-09T16:00:00.000Z",
    );
    expect(nextOccurrence(e, new Date("2026-12-17T00:00:00Z"))).toBeNull();
    const once = { ...e, repeatWeekly: false, repeatUntil: null };
    expect(occurrencesOf(once, new Date("2026-12-09T00:00:00Z"), new Date("2027-01-01T00:00:00Z"))).toEqual(
      [],
    );
    const forever = { ...e, repeatUntil: null };
    expect(nextOccurrence(forever, new Date("2027-06-01T00:00:00Z"))?.start.toISOString()).toBe(
      "2027-06-02T16:00:00.000Z",
    );
  });
});

describe("календарь: ввод", () => {
  const ok = {
    title: " Собрание PM ",
    description: "",
    location: "ELSH",
    startsAt: "2026-12-09T19:00",
    endsAt: "2026-12-09T20:00",
    scope: "department",
    department: "PM",
  };

  it("правильное событие; время — МСК", () => {
    expect(checkCalendarEvent(ok, NOW)).toEqual({
      title: "Собрание PM",
      description: "",
      location: "ELSH",
      scope: "department",
      department: "PM",
      startsAt: new Date("2026-12-09T16:00:00Z"),
      endsAt: new Date("2026-12-09T17:00:00Z"),
      repeatWeekly: false,
      repeatUntil: null,
    });
    expect(checkCalendarEvent({ ...ok, scope: "ems", department: "PM" }, NOW)).toMatchObject({
      scope: "ems",
      department: null,
    });
  });

  it("ошибки ввода", () => {
    expect(checkCalendarEvent({ ...ok, title: "  " }, NOW)).toMatch(/название/);
    expect(checkCalendarEvent({ ...ok, endsAt: "2026-12-09T19:00" }, NOW)).toMatch(/позже начала/);
    expect(checkCalendarEvent({ ...ok, endsAt: "2026-12-30T19:00" }, NOW)).toMatch(/не длиннее 14 дней/);
    expect(checkCalendarEvent({ ...ok, scope: "family" }, NOW)).toMatch(/кому видно/);
    expect(checkCalendarEvent({ ...ok, department: "EMS" }, NOW)).toMatch(/отдел/);
    expect(
      checkCalendarEvent({ ...ok, startsAt: "2026-12-01T19:00", endsAt: "2026-12-01T20:00" }, NOW),
    ).toMatch(/прошло/);
    expect(
      checkCalendarEvent({ ...ok, startsAt: "2028-01-01T19:00", endsAt: "2028-01-01T20:00" }, NOW),
    ).toMatch(/через год/);
  });

  it("повтор: до даты включительно, прошлое начало повторяющегося — можно, если будут ещё разы", () => {
    const r = checkCalendarEvent(
      {
        ...ok,
        startsAt: "2026-12-02T19:00",
        endsAt: "2026-12-02T20:00",
        repeatWeekly: true,
        repeatUntil: "2026-12-16",
      },
      NOW,
    );
    expect(r).toMatchObject({ repeatWeekly: true, repeatUntil: new Date("2026-12-16T20:59:00Z") });
    expect(checkCalendarEvent({ ...ok, repeatWeekly: true, repeatUntil: "2026-12-01" }, NOW)).toMatch(
      /не раньше начала/,
    );
    expect(checkCalendarEvent({ ...ok, repeatWeekly: true, endsAt: "2026-12-17T20:00" }, NOW)).toMatch(
      /не длиннее недели/,
    );
    expect(checkCalendarEvent({ ...ok, repeatWeekly: true, repeatUntil: "" }, NOW)).toMatchObject({
      repeatUntil: null,
    });
  });

  it("решение: отказ — с причиной", () => {
    expect(checkCalendarDecision({ approve: true })).toEqual({ approve: true, comment: "" });
    expect(checkCalendarDecision({ approve: false, comment: " " })).toMatch(/причину/);
    expect(checkCalendarDecision({ approve: false, comment: "Пересекается" })).toEqual({
      approve: false,
      comment: "Пересекается",
    });
  });
});

describe("календарь: права (events)", () => {
  it("видимость: открытое — все (гостям — сайт), EMS — сотрудники, отдел — его сотрудники, куратор отдела и руководство", () => {
    // Открытые события гостям и людям без роли EMS сайт показывает сам, без emsCan.
    expect(can(who(), { eventScope: "open" })).toBe(true);
    expect(can(guestish, { eventScope: "open" })).toBe(false);
    expect(can(guestish, { eventScope: "ems" })).toBe(false);
    expect(can(who("pm"), { eventScope: "ems" })).toBe(true);
    const dep = { eventScope: "department" as const, department: "PSID" as const };
    expect(can(who("psid"), dep)).toBe(true);
    expect(can(who("pm"), dep)).toBe(false);
    expect(can(who("pm", "hs"), dep)).toBe(false);
    expect(can(who("psid", "curator"), dep)).toBe(true);
    expect(can(who("acd"), dep)).toBe(true);
    expect(can(who("cd"), dep)).toBe(true);
  });

  it("публикация без согласования", () => {
    const pub = (scope: "department" | "ems" | "open", department: "PM" | "PSID" | null = null) => ({
      permission: "publish" as const,
      eventScope: scope,
      department,
    });
    // Руководство — любое, открытое — только оно.
    expect(can(who("acd"), pub("open"))).toBe(true);
    expect(can(who("cd"), pub("department", "PSID"))).toBe(true);
    expect(can(who("pm", "hs"), pub("open"))).toBe(false);
    expect(can(who("pm", "curator"), pub("open"))).toBe(false);
    // HighStaff и кураторы — свой отдел и весь EMS.
    expect(can(who("pm", "hs"), pub("department", "PM"))).toBe(true);
    expect(can(who("pm", "hs"), pub("department", "PSID"))).toBe(false);
    expect(can(who("pm", "hs"), pub("ems"))).toBe(true);
    expect(can(who("psid", "curator"), pub("department", "PSID"))).toBe(true);
    expect(can(who("psid", "curator"), pub("ems"))).toBe(true);
    // Обычный сотрудник — нет.
    expect(can(who("pm"), pub("department", "PM"))).toBe(false);
    expect(can(who("pm"), pub("ems"))).toBe(false);
    // Отменить чужое — те же, кто публикует.
    expect(can(who("pm", "hs"), { permission: "delete", eventScope: "department", department: "PM" })).toBe(
      true,
    );
    expect(can(who("pm"), { permission: "delete", eventScope: "department", department: "PM" })).toBe(false);
  });

  it("предложить: свой отдел или весь EMS; согласует HighStaff отдела или руководство, не автор", () => {
    const p = who("pm");
    expect(can(p, { permission: "create", eventScope: "department", department: "PM" })).toBe(true);
    expect(can(p, { permission: "create", eventScope: "department", department: "PSID" })).toBe(false);
    expect(can(p, { permission: "create", eventScope: "ems" })).toBe(true);
    expect(can(p, { permission: "create", eventScope: "open" })).toBe(false);
    expect(can(guestish, { permission: "create", eventScope: "ems" })).toBe(false);

    const dec = { permission: "approve" as const, department: "PM" as const, authorId: p.discordId };
    expect(can(who("pm", "hs"), dec)).toBe(true);
    expect(can(who("psid", "hs"), dec)).toBe(false);
    expect(can(who("pm", "curator"), dec)).toBe(false);
    expect(can(who("acd"), { ...dec, permission: "reject" })).toBe(true);
    const hs = who("pm", "hs");
    expect(can(hs, { ...dec, authorId: hs.discordId })).toBe(false);
  });
});

describe("приёмка 24: событие вне своих прав — на согласование", () => {
  it("сотрудник не публикует, а предлагает; согласует HighStaff отдела или руководство", () => {
    const p = who("pm");
    const ems = { eventScope: "ems" as const };
    // Сайт (`saveCalendarEvent`): нет права publish, но есть create — событие уходит в «pending».
    expect(can(p, { ...ems, permission: "publish" })).toBe(false);
    expect(can(p, { ...ems, permission: "create" })).toBe(true);
    // Согласовать своё нельзя; HighStaff отдела автора и руководство — могут.
    const dec = { permission: "approve" as const, department: "PM" as const, authorId: p.discordId };
    expect(can(p, dec)).toBe(false);
    expect(can(who("pm", "hs"), dec)).toBe(true);
    expect(can(who("cd"), dec)).toBe(true);
    // Личное событие права не проверяет: его видит только автор — выборка `listCalendarEvents`
    // (MySQL-тест «календарь (А2)»: чужое личное в выдаче не появляется).
  });
});

describe("Д8: панель руководства", () => {
  it("видят CD, DCD и ACD; HighStaff и кураторы — нет", () => {
    const m = (a: EmsActor) => emsCan(a, { object: "management", permission: "view" }).allowed;
    expect(m(who("cd"))).toBe(true);
    expect(m(who("acd"))).toBe(true);
    expect(m(who("pm", "hs"))).toBe(false);
    expect(m(who("pm", "curator"))).toBe(false);
    expect(m(who("pm"))).toBe(false);
  });
});
