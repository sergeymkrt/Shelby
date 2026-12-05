import { describe, expect, it } from "vitest";
import {
  checkPsidResult,
  checkPsidRules,
  checkPsidSlot,
  DEFAULT_PSID_RULES,
  type EmsActor,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  FORM_MEDIA_KEY,
  mskWeekStart,
  nextSlotAt,
  parsePsidRules,
  PSID_RULES_SCOPE,
  resolveEmsActor,
  resultOpen,
  slotAt,
  slotText,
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
  resolveEmsActor({ discordId: `${100000000000000000 + ++seq}`, roleIds: ["ems", ...roles], mappings: MAP });
const can = (a: EmsActor, r: EmsRightsRequest) => emsCan(a, r).allowed;

const A = "111111111111111111";
const B = "222222222222222222";
const staff = new Set([A, B]);

describe("проверки PSID: настройки", () => {
  it("по умолчанию — 6 фракций, напоминание за 30 минут; область короче 8 знаков", () => {
    expect(parsePsidRules(null)).toEqual(DEFAULT_PSID_RULES);
    expect(parsePsidRules("{")).toEqual(DEFAULT_PSID_RULES);
    expect(DEFAULT_PSID_RULES.factions).toEqual(["LSPD", "LSCSD", "FIB", "SANG", "GOV", "WN"]);
    expect(PSID_RULES_SCOPE.length).toBeLessThanOrEqual(8);
  });

  it("фракции без пустых и повторов; канал — ID; минуты — 0…1440", () => {
    expect(
      checkPsidRules({ factions: [" LSPD ", "LSPD", "", "EMS"], channelId: A, remindMinutes: "15" }),
    ).toEqual({ factions: ["LSPD", "EMS"], channelId: A, mentionRole: true, remindMinutes: 15, note: "" });
    expect(checkPsidRules({ factions: [] })).toMatch(/фракция/);
    expect(checkPsidRules({ factions: ["X"], channelId: "abc" })).toMatch(/канал/);
    expect(checkPsidRules({ factions: ["X"], remindMinutes: -1 })).toMatch(/минут/);
    expect(checkPsidRules({ factions: ["X"], mentionRole: false })).toMatchObject({
      mentionRole: false,
      channelId: null,
      remindMinutes: 0,
    });
  });
});

describe("проверки PSID: время", () => {
  it("неделя — с понедельника 00:00 МСК", () => {
    // Суббота 2026-12-05 15:00 МСК → понедельник 2026-11-30 00:00 МСК = 29.11 21:00 UTC.
    expect(mskWeekStart(new Date("2026-12-05T12:00:00Z")).toISOString()).toBe("2026-11-29T21:00:00.000Z");
    // Понедельник 00:30 МСК — ещё эта неделя.
    expect(mskWeekStart(new Date("2026-11-29T21:30:00Z")).toISOString()).toBe("2026-11-29T21:00:00.000Z");
    // Воскресенье 23:30 МСК — прошлая.
    expect(mskWeekStart(new Date("2026-11-29T20:30:00Z")).toISOString()).toBe("2026-11-22T21:00:00.000Z");
  });

  it("раз проверки на неделе и ближайший раз", () => {
    const week = new Date("2026-11-29T21:00:00Z");
    const slot = { weekday: 6, minute: 18 * 60 };
    expect(slotAt(slot, week).toISOString()).toBe("2026-12-05T15:00:00.000Z");
    expect(nextSlotAt(slot, new Date("2026-12-05T12:00:00Z")).toISOString()).toBe("2026-12-05T15:00:00.000Z");
    expect(nextSlotAt(slot, new Date("2026-12-05T16:00:00Z")).toISOString()).toBe("2026-12-12T15:00:00.000Z");
    expect(slotText({ weekday: 1, minute: 9 * 60 + 5 })).toBe("Пн 09:05");
  });

  it("результат — с начала и до 14 дней после", () => {
    const at = new Date("2026-12-05T15:00:00Z");
    expect(resultOpen(at, new Date("2026-12-05T14:59:00Z"))).toBe(false);
    expect(resultOpen(at, new Date("2026-12-05T15:00:00Z"))).toBe(true);
    expect(resultOpen(at, new Date("2026-12-19T15:00:00Z"))).toBe(true);
    expect(resultOpen(at, new Date("2026-12-19T15:01:00Z"))).toBe(false);
  });
});

describe("проверки PSID: ввод", () => {
  it("проверка в графике: день, время, фракция из справочника, ответственный из списка", () => {
    expect(
      checkPsidSlot(
        { weekday: "3", time: "18:30", faction: "FIB", responsibleId: A, note: " x " },
        DEFAULT_PSID_RULES,
        staff,
      ),
    ).toEqual({ weekday: 3, minute: 18 * 60 + 30, faction: "FIB", responsibleId: A, note: "x" });
    const ok = { weekday: 1, time: "10:00", faction: "LSPD", responsibleId: A };
    expect(checkPsidSlot({ ...ok, weekday: 8 }, DEFAULT_PSID_RULES, staff)).toMatch(/день/);
    expect(checkPsidSlot({ ...ok, time: "24:00" }, DEFAULT_PSID_RULES, staff)).toMatch(/время/);
    expect(checkPsidSlot({ ...ok, faction: "EMS" }, DEFAULT_PSID_RULES, staff)).toMatch(/фракцию/);
    expect(checkPsidSlot({ ...ok, responsibleId: "333333333333333333" }, DEFAULT_PSID_RULES, staff)).toMatch(
      /ответственного/,
    );
  });

  it("проведена — нужны доказательства; не проведена — причина; участники из списка", () => {
    expect(
      checkPsidResult(
        { conducted: true, participants: [A, A, B], evidence: { links: ["https://x.y/z"] } },
        staff,
        FORM_MEDIA_KEY,
      ),
    ).toEqual({
      conducted: true,
      participants: [A, B],
      comment: "",
      evidence: { files: [], links: ["https://x.y/z"] },
    });
    expect(checkPsidResult({ conducted: true }, staff, FORM_MEDIA_KEY)).toMatch(/доказательства/);
    expect(checkPsidResult({ conducted: false, comment: "" }, staff, FORM_MEDIA_KEY)).toMatch(/почему/);
    expect(
      checkPsidResult({ conducted: false, comment: "Фракция не пришла" }, staff, FORM_MEDIA_KEY),
    ).toMatchObject({
      conducted: false,
    });
    expect(
      checkPsidResult(
        { conducted: false, comment: "x", participants: ["333333333333333333"] },
        staff,
        FORM_MEDIA_KEY,
      ),
    ).toMatch(/Участники/);
    expect(checkPsidResult({}, staff, FORM_MEDIA_KEY)).toMatch(/проведена/);
    expect(
      checkPsidResult({ conducted: true, evidence: { files: ["../etc"] } }, staff, FORM_MEDIA_KEY),
    ).toMatch(/Файл/);
  });
});

describe("проверки PSID: права", () => {
  const ch = (permission: EmsRightsRequest["permission"], extra = {}) =>
    ({ permission, object: "checks", department: "PSID", ...extra }) as EmsRightsRequest;

  it("график видят PSID, куратор PSID и руководство; другой отдел — нет", () => {
    expect(can(who("psid"), ch("view"))).toBe(true);
    expect(can(who("pm", "curator"), ch("view"))).toBe(false);
    expect(can(who("psid", "curator"), ch("view"))).toBe(true);
    expect(can(who("acd"), ch("view"))).toBe(true);
    expect(can(who("cd"), ch("view"))).toBe(true);
    expect(can(who("pm"), ch("view"))).toBe(false);
  });

  it("правит куратор PSID; HighStaff PSID — нет", () => {
    expect(can(who("psid", "curator"), ch("configure"))).toBe(true);
    expect(can(who("psid", "hs"), ch("configure"))).toBe(false);
    expect(can(who("pm", "curator"), ch("configure"))).toBe(false);
  });

  it("результат: ответственный, HighStaff и куратор PSID, ACD; обычный PSID — только свою", () => {
    const p = who("psid");
    expect(can(p, ch("create", { organizerId: p.discordId }))).toBe(true);
    expect(can(p, ch("create", { organizerId: A }))).toBe(false);
    expect(can(p, ch("create"))).toBe(false);
    expect(can(who("psid", "hs"), ch("create", { organizerId: A }))).toBe(true);
    expect(can(who("acd"), ch("create", { organizerId: A }))).toBe(true);
    expect(can(who("pm", "hs"), ch("create", { organizerId: A }))).toBe(false);
  });
});

/**
 * Приёмка 19 (§16): график сначала пуст, куратор PSID добавляет повторяющийся слот; его видят PSID
 * и руководство, не чужие отделы. Запись и повтор в базе — MySQL-тест «проверки PSID (этап 10)…».
 */
describe("приёмка 19: график PSID", () => {
  const ch = (permission: EmsRightsRequest["permission"]) =>
    ({ permission, object: "checks", department: "PSID" }) as EmsRightsRequest;

  it("куратор PSID добавляет слот; он повторяется каждую неделю; видят PSID и руководство, не другие отделы", () => {
    const curator = who("psid", "curator");
    expect(can(curator, ch("configure"))).toBe(true);
    const slot = checkPsidSlot(
      { weekday: 3, time: "19:30", faction: "FIB", responsibleId: A, note: "" },
      DEFAULT_PSID_RULES,
      staff,
    );
    if (typeof slot === "string") throw new Error(slot);
    const weeks = [0, 1, 2].map((i) =>
      slotAt(slot, new Date(new Date("2026-11-29T21:00:00Z").getTime() + i * 7 * 86_400_000)).toISOString(),
    );
    expect(weeks).toEqual([
      "2026-12-02T16:30:00.000Z",
      "2026-12-09T16:30:00.000Z",
      "2026-12-16T16:30:00.000Z",
    ]);

    for (const viewer of [who("psid"), who("psid", "hs"), curator, who("acd"), who("cd")])
      expect(can(viewer, ch("view"))).toBe(true);
    for (const outsider of [who(), who("pm"), who("pm", "hs"), who("pm", "curator")])
      expect(can(outsider, ch("view"))).toBe(false);
    for (const editor of [who("psid"), who("psid", "hs"), who("acd"), who("pm", "curator")])
      expect(can(editor, ch("configure"))).toBe(false);
    // CD/DCD — общее право руководства на всё в EMS.
    expect(can(who("cd"), ch("configure"))).toBe(true);
  });
});
