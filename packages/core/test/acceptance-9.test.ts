import { describe, expect, it } from "vitest";
import {
  absenceSlotsOf,
  absenceStage,
  canRequest,
  checkPunishmentRules,
  DEFAULT_PUNISHMENT_RULES,
  type EmsActor,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  isPunishmentOverdue,
  needsStagedApproval,
  punishmentStep,
  punishmentTrack,
  resolveEmsActor,
  stepLabel,
  workoffNote,
} from "../src/site";

/**
 * Приёмка этапа 9 — сценарии 16–18 ТЗ (§16) на правилах и правах. Записи в базе по тем же сценариям —
 * в packages/db/test/mysql.test.ts («взыскания (Г5а)…», «отсутствия (Г5б)…», «приёмка 16–18…»).
 */
const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `a${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });
const can = (a: EmsActor, r: EmsRightsRequest) => emsCan(a, r).allowed;
const R = DEFAULT_PUNISHMENT_RULES;
const T = new Date("2026-12-04T10:00:00Z");

describe("приёмка 16: проект среднего HAD и выдача HighStaff HAD", () => {
  const pun = (permission: EmsRightsRequest["permission"], extra = {}) =>
    ({
      permission,
      object: "punishments",
      department: "PM",
      subjectId: "target",
      ...extra,
    }) as EmsRightsRequest;
  const middle = who("had");
  const senior = who("had", "hs");

  it("средний HAD создаёт только проект: выдать сразу и одобрить свой не может", () => {
    expect(can(middle, pun("create"))).toBe(true);
    expect(can(middle, pun("assign"))).toBe(false);
    expect(can(middle, pun("approve", { authorId: middle.discordId }))).toBe(false);
  });

  it("HighStaff HAD выдаёт сразу и одобряет проект среднего HAD", () => {
    expect(can(senior, pun("assign"))).toBe(true);
    expect(can(senior, pun("approve", { authorId: middle.discordId }))).toBe(true);
  });

  it("проект не в счёте: ступень считается при одобрении от действующих", () => {
    // Сотрудник с одним действующим: проект ещё не ступень, после одобрения — 2/3.
    expect(punishmentStep("strict", "ordinary", 1, R, T)?.step).toBe(2);
  });
});

describe("приёмка 17: просрочка, отработки 1/3 и 2/3, предел IN и HighStaff", () => {
  const rules = checkPunishmentRules({
    ...R,
    workoff: { ...R.workoff, PM: ["Выплата 5000", "Две выплаты по 5000"] },
  });
  if (typeof rules === "string") throw new Error(rules);

  it("срок отработки — от категории; просроченное помечается, следующее само не выдаётся", () => {
    const p = punishmentStep("strict", "ordinary", 0, rules, T)!;
    expect(
      isPunishmentOverdue({ status: "active", dueAt: p.dueAt }, new Date(T.getTime() + 47 * 3_600_000)),
    ).toBe(false);
    expect(
      isPunishmentOverdue({ status: "active", dueAt: p.dueAt }, new Date(T.getTime() + 48 * 3_600_000)),
    ).toBe(true);
    expect(punishmentStep("strict", "senior", 0, rules, T)?.dueAt).toEqual(
      new Date(T.getTime() + 72 * 3_600_000),
    );
  });

  it("на 1/3 и 2/3 — своя отработка, каждое взыскание отрабатывается отдельно; на пределе — нет", () => {
    expect(workoffNote(rules, "PM", 1)).toBe("Выплата 5000");
    expect(workoffNote(rules, "PM", 2)).toBe("Две выплаты по 5000");
    const base = { kind: "strict", status: "active" };
    // Отработка подаётся на каждое взыскание (вторая на то же — нет: проверка в базе).
    expect(canRequest({ ...base, final: false }, "workoff")).toBeNull();
    expect(canRequest({ ...base, final: true }, "workoff")).not.toBeNull();
    expect(canRequest({ ...base, final: false, status: "worked_off" }, "workoff")).not.toBeNull();
  });

  it("предел: обычный состав 3/3 — увольнение, IN 2/2, HighStaff 2/2 — снятие с должности", () => {
    const trackOf = (a: EmsActor) => punishmentTrack(a, 3);
    expect(trackOf(who("pm"))).toBe("PM");
    expect(trackOf(who("in"))).toBe("intern");
    expect(trackOf(who("pm", "hs"))).toBe("senior");
    expect(punishmentStep("strict", "PM", 2, rules, T)).toMatchObject({ step: 3, final: true });
    expect(punishmentStep("strict", "intern", 1, rules, T)).toMatchObject({ step: 2, final: true });
    const hs = punishmentStep("strict", "senior", 1, rules, T)!;
    expect(
      stepLabel(
        { step: hs.step, stepLimit: hs.limit, final: hs.final, track: "senior", department: "PM" },
        rules,
      ),
    ).toBe("2/2 · Снятие с должности");
  });
});

describe("приёмка 18: отпуска и чужие периоды", () => {
  const abs = (permission: EmsRightsRequest["permission"], author: EmsActor) =>
    ({
      permission,
      object: "absences",
      department: "PM",
      authorId: author.discordId,
      subjectId: author.discordId,
      author,
    }) as EmsRightsRequest;

  it("обычный отпуск одобряет HAD одним решением", () => {
    const pm = who("pm");
    expect(needsStagedApproval(pm, "ic")).toBe(false);
    expect(can(who("had"), abs("approve", pm))).toBe(true);
    expect(can(who("pm", "hs"), abs("approve", pm))).toBe(false);
  });

  it("отпуск HighStaff — куратор отдела, потом CD/DCD; HAD не согласует", () => {
    const author = who("pm", "hs");
    expect(needsStagedApproval(author, "ooc")).toBe(true);
    expect(can(who("had"), abs("approve", author))).toBe(false);
    expect(can(who("had", "hs"), abs("approve", author))).toBe(false);
    expect(absenceSlotsOf(who("had", "hs"), ["PM"])).toEqual([]);
    expect(absenceSlotsOf(who("pm", "curator"), ["PM"])).toEqual(["curator"]);
    expect(absenceSlotsOf(who("cd"), ["PM"])).toEqual(["chief"]);
    expect(absenceStage([], true)).toBe("curator");
    expect(absenceStage(["curator"], true)).toBe("chief");
  });

  it("сотрудник видит свои периоды, чужие — нет", () => {
    const me = who("pm");
    const other = who("pm");
    expect(can(me, abs("view", me))).toBe(true);
    expect(can(me, abs("view", other))).toBe(false);
  });
});
