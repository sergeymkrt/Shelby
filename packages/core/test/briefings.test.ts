import { describe, expect, it } from "vitest";
import {
  briefingAnnouncement,
  briefingPhase,
  briefingReportDue,
  briefingScope,
  checkBriefingDraft,
  checkBriefingFinish,
  checkBriefingRules,
  checkWorkType,
  DEFAULT_BRIEFING_RULES,
  type EmsRoleMapping,
  emsCan,
  isBriefingOverrun,
  parseBriefingRules,
  resolveEmsActor,
  workTypeText,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "ins", siteRole: "instructor", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]) =>
  resolveEmsActor({ discordId: `10000000000000000${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

const NOW = new Date("2026-12-09T14:00:00.000Z"); // 17:00 МСК
const RULES = DEFAULT_BRIEFING_RULES;

describe("брифинги: кто проводит (№119)", () => {
  it("руководство и старший состав HAD — для всех отделов", () => {
    for (const a of [who("cd"), who("acd"), who("had", "hs"), who("had", "ins")])
      expect(briefingScope(a)).toEqual({
        departments: ["PM", "IN", "DI", "PSID", "HAD"],
        approvalForMany: false,
      });
  });

  it("средний состав HAD — для любого, для нескольких — с согласованием", () => {
    expect(briefingScope(who("had"))).toMatchObject({ approvalForMany: true });
    expect(briefingScope(who("had")).departments).toHaveLength(5);
  });

  it("старший состав отдела — свой; DI — ещё IN; сотрудник DI — только IN; средний состав — никак", () => {
    expect(briefingScope(who("pm", "hs")).departments).toEqual(["PM"]);
    expect(briefingScope(who("pm", "ins")).departments).toEqual(["PM"]);
    expect(briefingScope(who("di", "hs")).departments).toEqual(["IN", "DI"]);
    expect(briefingScope(who("di")).departments).toEqual(["IN"]);
    expect(briefingScope(who("pm")).departments).toEqual([]);
    expect(briefingScope(null).departments).toEqual([]);
  });
});

describe("брифинги: создание", () => {
  const ok = { departments: ["PM"], startsAt: "2026-12-09T17:30", withReport: true, location: "", note: "" };
  const scope = briefingScope(who("had", "hs"));

  it("за 15–40 минут, место по умолчанию", () => {
    expect(checkBriefingDraft(ok, scope, RULES, NOW)).toEqual({
      departments: ["PM"],
      startsAt: new Date("2026-12-09T14:30:00.000Z"),
      withReport: true,
      location: RULES.location,
      note: "",
      needsApproval: false,
    });
    expect(checkBriefingDraft({ ...ok, startsAt: "2026-12-09T17:10" }, scope, RULES, NOW)).toMatch(
      /не позднее/,
    );
    expect(checkBriefingDraft({ ...ok, startsAt: "2026-12-09T17:45" }, scope, RULES, NOW)).toMatch(
      /не раньше/,
    );
    expect(checkBriefingDraft({ ...ok, departments: [] }, scope, RULES, NOW)).toMatch(/отделы/);
  });

  it("чужой отдел нельзя; средний HAD на несколько — согласование", () => {
    expect(
      checkBriefingDraft({ ...ok, departments: ["DI"] }, briefingScope(who("pm", "hs")), RULES, NOW),
    ).toMatch(/DI/);
    const mid = briefingScope(who("had"));
    expect(checkBriefingDraft(ok, mid, RULES, NOW)).toMatchObject({ needsApproval: false });
    expect(checkBriefingDraft({ ...ok, departments: ["PM", "DI"] }, mid, RULES, NOW)).toMatchObject({
      needsApproval: true,
    });
  });
});

describe("брифинги: ход и завершение", () => {
  const b = { status: "scheduled", startsAt: new Date("2026-12-09T14:30:00.000Z"), withReport: true };

  it("фазы и 40 минут", () => {
    expect(briefingPhase(b, NOW)).toBe("scheduled");
    expect(briefingPhase(b, new Date("2026-12-09T14:31:00.000Z"))).toBe("running");
    expect(briefingPhase({ ...b, status: "approval" }, new Date("2026-12-09T14:31:00.000Z"))).toBe("expired");
    expect(isBriefingOverrun(b, new Date("2026-12-09T15:05:00.000Z"))).toBe(false);
    expect(isBriefingOverrun(b, new Date("2026-12-09T15:11:00.000Z"))).toBe(true);
    expect(briefingReportDue(new Date("2026-12-09T15:00:00.000Z"))).toEqual(
      new Date("2026-12-09T15:30:00.000Z"),
    );
  });

  it("не пришли — кто в онлайне, но не на брифинге; период — с завершения, до 60 минут (№128)", () => {
    const end = new Date("2026-12-09T15:00:20.000Z");
    const raw = { present: "111, 222", online: "111 222 333\n444", minutes: "45" };
    expect(checkBriefingFinish(raw, b, end)).toEqual({
      present: ["111", "222"],
      online: ["111", "222", "333", "444"],
      absent: ["333", "444"],
      period: { from: new Date("2026-12-09T15:00:00.000Z"), to: new Date("2026-12-09T15:45:00.000Z") },
    });
    expect(checkBriefingFinish({ ...raw, minutes: 61 }, b, end)).toMatch(/до 60 минут/);
    expect(checkBriefingFinish({ ...raw, minutes: "" }, b, end)).toMatch(/до 60 минут/);
    expect(checkBriefingFinish({ ...raw, present: "" }, b, end)).toMatch(/на брифинге/);
    expect(checkBriefingFinish({ present: "1", online: "" }, { ...b, withReport: false }, end)).toMatchObject(
      {
        absent: [],
        period: null,
      },
    );
  });

  it("объявление: роли отделов и место", () => {
    const m = briefingAnnouncement({
      startsAt: new Date("2026-12-09T14:55:00.000Z"),
      departments: ["PM", "IN"],
      roles: { PM: "555" },
      location: "на задней парковке ELSH",
      organizerId: "777",
    });
    expect(m.content).toContain("В 17:55 пройдет брифинг для <@&555>, IN на задней парковке ELSH.");
    expect(m.mentionRoles).toEqual(["555"]);
    // №124: для всех отделов — одна роль фракции.
    const all = briefingAnnouncement({
      startsAt: new Date("2026-12-09T14:55:00.000Z"),
      departments: ["PM", "IN", "DI", "PSID", "HAD"],
      roles: { PM: "555" },
      factionRole: "999",
      location: "у больницы",
      organizerId: "777",
    });
    expect(all.content).toContain("брифинг для <@&999> у больницы.");
    expect(all.mentionRoles).toEqual(["999"]);
  });

  it("неявку одобряет старший состав HAD и руководство — даже проводивший", () => {
    const hs = who("had", "hs");
    const req = (a: { discordId: string }) => ({
      permission: "approve" as const,
      object: "punishments" as const,
      department: "PM" as const,
      authorId: a.discordId,
      subjectId: "9",
      fromBriefing: true,
      seniorSubject: false,
    });
    expect(emsCan(hs, req(hs)).allowed).toBe(true);
    const cd = who("cd");
    expect(emsCan(cd, req(cd)).allowed).toBe(true);
    // ACD взыскания не рассматривает (жёсткий запрет) — и за неявку тоже.
    const acd = who("acd");
    expect(emsCan(acd, req(acd)).allowed).toBe(false);
    const mid = who("had");
    expect(emsCan(mid, req(mid)).allowed).toBe(false);
    expect(emsCan(hs, { ...req(hs), subjectId: hs.discordId }).allowed).toBe(false);
  });
});

describe("брифинги: настройки и вид работы", () => {
  it("статья и место", () => {
    expect(checkBriefingRules({ channelId: null, article: "13.8", location: "у больницы" })).toEqual({
      channelId: null,
      article: "13.8",
      location: "у больницы",
    });
    expect(checkBriefingRules({ article: "абв", location: "x" })).toMatch(/Статья/);
    expect(parseBriefingRules("мусор")).toEqual(DEFAULT_BRIEFING_RULES);
  });

  it("ПМП или больничная работа", () => {
    expect(checkWorkType({ type: "fa" })).toBe("fa");
    expect(checkWorkType({ type: "hospital", items: ["vaccines", "certs"] })).toBe("hospital:certs,vaccines");
    expect(checkWorkType({ type: "hospital", items: [] })).toMatchObject({ error: expect.any(String) });
    expect(workTypeText("hospital:certs,vaccines")).toBe("Больничная работа: справки, вакцины");
    expect(workTypeText("fa")).toBe("ПМП");
  });
});
