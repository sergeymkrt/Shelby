import { describe, expect, it } from "vitest";
import {
  checkTruancyReport,
  checkTruancyRoute,
  type EmsRoleMapping,
  emsCan,
  FORM_MEDIA_KEY,
  parseTruancyStart,
  resolveEmsActor,
  type TruancyBookedCheck,
  truancyBookingProblem,
  truancyFinish,
  truancyPhase,
  truancyPost,
  verifyTruants,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "dep", siteRole: "dep_head", department: "HAD" },
  { discordRoleId: "head", siteRole: "head", department: "HAD" },
  { discordRoleId: "cur", siteRole: "curator", department: "HAD" },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]) =>
  resolveEmsActor({ discordId: `10000000000000000${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

const NOW = new Date("2026-12-11T12:00:00.000Z"); // 15:00 МСК
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
const check = (authorId: string, routeId: number, min: number, extra: Partial<TruancyBookedCheck> = {}) => ({
  authorId,
  routeId,
  startsAt: at(min),
  status: "booked",
  cancelledAt: null,
  ...extra,
});

describe("проверка на прогулы: бронь", () => {
  it("окно — от минуты до двух часов", () => {
    expect(truancyBookingProblem({ authorId: "a", routeId: 1, startsAt: at(0) }, [], NOW)?.reason).toMatch(
      /не позднее/,
    );
    expect(truancyBookingProblem({ authorId: "a", routeId: 1, startsAt: at(121) }, [], NOW)?.reason).toMatch(
      /не раньше/,
    );
    expect(truancyBookingProblem({ authorId: "a", routeId: 1, startsAt: at(120) }, [], NOW)).toBeNull();
  });

  it("свои проверки — раз в 30 минут, с ближайшим временем; будущие брони тоже считаются", () => {
    const p = truancyBookingProblem(
      { authorId: "a", routeId: 2, startsAt: at(70) },
      [check("a", 1, 60)],
      NOW,
    );
    expect(p?.reason).toMatch(/30 минут/);
    expect(p?.nextAt).toEqual(at(90));
    expect(
      truancyBookingProblem({ authorId: "a", routeId: 2, startsAt: at(90) }, [check("a", 1, 60)], NOW),
    ).toBeNull();
  });

  it("маршрут разными — раз в 60 минут, тем же — раз в 120", () => {
    expect(
      truancyBookingProblem({ authorId: "b", routeId: 1, startsAt: at(50) }, [check("a", 1, 0)], NOW)?.reason,
    ).toMatch(/60 минут/);
    expect(
      truancyBookingProblem({ authorId: "b", routeId: 1, startsAt: at(60) }, [check("a", 1, 0)], NOW),
    ).toBeNull();
    const own = truancyBookingProblem(
      { authorId: "a", routeId: 1, startsAt: at(100) },
      [check("a", 1, -10, { status: "review" })],
      NOW,
    );
    expect(own?.reason).toMatch(/120 минут/);
    expect(own?.nextAt).toEqual(at(110));
  });

  it("отмена до начала КД не даёт, после начала — даёт", () => {
    const before = check("a", 1, 10, { status: "cancelled", cancelledAt: at(-1) });
    expect(truancyBookingProblem({ authorId: "a", routeId: 1, startsAt: at(15) }, [before], NOW)).toBeNull();
    const after = check("a", 1, -5, { status: "cancelled", cancelledAt: at(-2) });
    expect(
      truancyBookingProblem({ authorId: "a", routeId: 2, startsAt: at(10) }, [after], NOW)?.reason,
    ).toMatch(/30 минут/);
  });

  it("не больше двух броней; просроченная слот не занимает", () => {
    const two = [check("a", 1, 40), check("a", 2, 80)];
    expect(truancyBookingProblem({ authorId: "a", routeId: 3, startsAt: at(115) }, two, NOW)?.reason).toMatch(
      /не больше 2/,
    );
    const overdue = [check("a", 1, -40), check("a", 2, 40)];
    expect(truancyBookingProblem({ authorId: "a", routeId: 3, startsAt: at(80) }, overdue, NOW)).toBeNull();
  });

  it("время ЧЧ:ММ МСК — ближайшее впереди", () => {
    expect(parseTruancyStart("15:30", NOW)).toEqual(at(30));
    expect(parseTruancyStart("14:00", NOW)).toEqual(at(23 * 60));
    expect(parseTruancyStart("25:00", NOW)).toBeNull();
  });
});

describe("проверка на прогулы: фазы и отчёт", () => {
  it("фаза по времени и конец не позже 30 минут", () => {
    const c = { status: "booked", startsAt: at(0) };
    expect(truancyPhase(c, at(-1))).toBe("waiting");
    expect(truancyPhase(c, at(10))).toBe("active");
    expect(truancyPhase(c, at(30))).toBe("overdue");
    expect(truancyFinish(at(0), at(24))).toEqual(at(24));
    expect(truancyFinish(at(0), at(90))).toEqual(at(30));
  });

  it("отчёт: доказательства обязательны, Static — из текста", () => {
    expect(checkTruancyReport({ evidence: { files: [], links: [] } }, FORM_MEDIA_KEY)).toMatch(/скриншоты/);
    expect(
      checkTruancyReport(
        { evidence: { links: ["https://imgur.com/x"] }, statics: "123, 456 123" },
        FORM_MEDIA_KEY,
      ),
    ).toMatchObject({ statics: ["123", "456"] });
  });

  it("маршрут: точки по строкам", () => {
    expect(checkTruancyRoute({ number: "3", points: "Мэрия\n\nПляж " })).toEqual({
      number: 3,
      points: ["Мэрия", "Пляж"],
    });
    expect(checkTruancyRoute({ number: 0, points: "x" })).toMatch(/Номер/);
  });

  it("сверка: не найден, отпуск, перерыв, старший состав, прошёл", () => {
    const people = [
      { discordId: "1", name: "A", staticId: "11", senior: false },
      { discordId: "2", name: "B", staticId: "22", senior: false },
      { discordId: "3", name: "C", staticId: "33", senior: true },
      { discordId: "4", name: "D", staticId: "44", senior: false },
    ];
    const absences = [
      { subjectId: "1", kind: "ic", startsAt: at(-600), endsAt: at(5) },
      { subjectId: "2", kind: "break", startsAt: at(20), endsAt: at(40) },
      { subjectId: "4", kind: "break", startsAt: at(30), endsAt: at(40) },
    ];
    const v = verifyTruants(
      ["11", "22", "33", "44", "99"],
      { from: at(0), to: at(24), authorId: "x" },
      people,
      absences,
    );
    expect(v.map((x) => x.outcome)).toEqual(["absence", "break", "senior", "ok", "unknown"]);
  });

  it("пост в канал: без прогульщиков — «Не выявлены»", () => {
    const m = truancyPost({
      id: 1,
      phase: "review",
      authorId: "1",
      authorName: "A",
      authorStatic: "1",
      routeNumber: 1,
      startsAt: at(0),
      endsAt: at(24),
      evidence: { files: [], links: ["https://x.y/z"] },
      verdicts: [],
      reviewerId: null,
      rejectReason: null,
    });
    expect(m.embeds?.[0]?.title).toBe("Отчёт о проверке на прогулы");
    expect(m.embeds?.[0]?.fields?.find((f) => f.name === "Выявленные прогульщики")?.value).toBe(
      "Не выявлены",
    );
    expect(m.embeds?.[0]?.fields?.find((f) => f.name === "Время проверки")?.value).toBe("15:00–15:24 МСК");
  });
});

describe("проверка на прогулы: права", () => {
  const can = (a: ReturnType<typeof who>, r: Parameters<typeof emsCan>[1]) => emsCan(a, r).allowed;
  const review = (author: ReturnType<typeof who>) =>
    ({ object: "truancy", permission: "approve", authorId: author.discordId, author }) as const;

  it("видят HAD и руководство, PM — нет", () => {
    expect(can(who("had"), { object: "truancy", permission: "view" })).toBe(true);
    expect(can(who("acd"), { object: "truancy", permission: "create" })).toBe(true);
    expect(can(who("pm"), { object: "truancy", permission: "view" })).toBe(false);
  });

  it("Dep Head и Head — отчёты обычных, не свои и не старшего состава", () => {
    const dep = who("had", "dep");
    const ordinary = who("had");
    expect(can(dep, review(ordinary))).toBe(true);
    expect(can(dep, review(dep))).toBe(false);
    expect(can(dep, review(who("had", "head")))).toBe(false);
    expect(can(who("had"), review(ordinary))).toBe(false);
  });

  it("куратор HAD — всех, кроме руководства, и свои; руководство — все", () => {
    const cur = who("had", "cur");
    expect(can(cur, review(who("had", "head")))).toBe(true);
    expect(can(cur, review(cur))).toBe(true);
    expect(can(cur, review(who("acd")))).toBe(false);
    const acd = who("acd");
    expect(can(acd, review(acd))).toBe(true);
    expect(can(cur, { ...review(who("had")), permission: "override_decision" })).toBe(true);
    expect(can(who("had", "dep"), { ...review(who("had")), permission: "override_decision" })).toBe(false);
  });

  it("проект выговора по проверке: старший состав HAD и руководство, даже свой; не себе", () => {
    const dep = who("had", "dep");
    const req = (subjectId: string) =>
      ({
        object: "punishments",
        permission: "approve",
        fromTruancy: true,
        authorId: dep.discordId,
        subjectId,
      }) as const;
    expect(can(dep, req("999"))).toBe(true);
    expect(can(dep, req(dep.discordId))).toBe(false);
    expect(can(who("acd"), req("999"))).toBe(true);
    expect(can(who("had"), req("999"))).toBe(false);
  });

  it("маршруты — куратор HAD и руководство", () => {
    expect(can(who("had", "cur"), { object: "truancy", permission: "configure" })).toBe(true);
    expect(can(who("had", "head"), { object: "truancy", permission: "configure" })).toBe(false);
  });
});
