import { describe, expect, it } from "vitest";
import {
  checkMemberEdit,
  type EmsActor,
  type EmsRoleMapping,
  emsCan,
  memberNickPrefix,
  planMemberRoles,
  positionTitlesOf,
  promotionOptions,
  resolveEmsActor,
  standingOf,
  withEmsNickPrefix,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "dep", siteRole: "dep_head", department: null },
  { discordRoleId: "head", siteRole: "head", department: null },
  { discordRoleId: "headpm", siteRole: "head", department: "PM" },
  { discordRoleId: "cur", siteRole: "curator", department: null },
  { discordRoleId: "ther", siteRole: "therapist", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];

let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

/** Роли после плана: как их поставит бот. */
function after(
  roles: string[],
  department: "PM" | "DI" | "HAD" | null,
  standing: "none" | "head" | "instructor" | "high_staff",
) {
  const roleIds = ["ems", ...roles];
  const plan = planMemberRoles({ roleIds, mappings: MAP, department, standing });
  if (typeof plan === "string") return plan;
  return [...new Set([...roleIds.filter((r) => !plan.remove.includes(r)), ...plan.add])].sort();
}

describe("место в отделе и роли Discord (№91)", () => {
  it("перевод: роль прежнего отдела и должность снимаются, остальные роли на месте", () => {
    expect(after(["pm", "ther", "музыка"], "DI", "none")).toEqual(["di", "ems", "ther", "музыка"].sort());
    expect(after(["pm", "hs", "headpm"], "DI", "instructor")).toEqual(["di", "ems", "instr"]);
    expect(after(["pm"], null, "none")).toEqual(["ems"]);
  });

  it("назначение: своя роль отдела точнее общей, вместе с HighStaff", () => {
    expect(after(["pm", "instr"], "PM", "head")).toEqual(["ems", "headpm", "hs", "pm"]);
    expect(after(["di"], "DI", "head")).toEqual(["di", "ems", "head", "hs"]);
    expect(after(["pm", "head", "hs"], "PM", "head")).toEqual(["ems", "head", "hs", "pm"]);
  });

  it("роль не сопоставлена или даёт лишнее — отказ, а не половина смены", () => {
    const part = MAP.filter((m) => m.discordRoleId !== "di");
    expect(planMemberRoles({ roleIds: ["ems"], mappings: part, department: "DI", standing: "none" })).toMatch(
      /не сопоставлена/,
    );
    const mixed: EmsRoleMapping[] = [
      ...MAP,
      { discordRoleId: "ems", siteRole: "high_staff", department: null },
    ];
    expect(
      planMemberRoles({ roleIds: ["ems", "pm"], mappings: mixed, department: "PM", standing: "none" }),
    ).toMatch(/вручную/);
  });

  it("роли руководства план не трогает", () => {
    const plan = planMemberRoles({
      roleIds: ["ems", "acd"],
      mappings: MAP,
      department: "PM",
      standing: "none",
    });
    expect(plan).toMatchObject({ add: ["pm"] });
    expect((plan as { remove: string[] }).remove).not.toContain("acd");
  });

  it("нынешняя ступень — старшая", () => {
    expect(standingOf(who("pm", "hs", "head", "instr"), "PM")).toBe("head");
    expect(standingOf(who("pm", "hs", "instr"), "PM")).toBe("high_staff");
    expect(standingOf(who("pm", "instr"), "PM")).toBe("instructor");
    expect(standingOf(who("pm"), "PM")).toBe("none");
  });

  it("ник под место: префикс меняется, имя и Static остаются (№101)", () => {
    expect(memberNickPrefix(who("di"), "DI", "dep_head")).toBe("Dep.Head DI");
    expect(memberNickPrefix(who("di"), "DI", "curator")).toBe("Cur. DI");
    expect(memberNickPrefix(who("di"), "PM", "none")).toBe("PM");
    expect(memberNickPrefix(who("di"), null, "none")).toBeNull();
    expect(memberNickPrefix(who("acd"), "DI", "head")).toBeNull();
    expect(withEmsNickPrefix("Inst. DI | Yan Shelby | 25307", "Head DI")).toBe(
      "Head DI | Yan Shelby | 25307",
    );
    expect(withEmsNickPrefix("Yan Shelby | 25307", "DI")).toBe("DI | Yan Shelby | 25307");
    expect(withEmsNickPrefix(null, "DI")).toBeNull();
    // Не влезает в 32 знака — только отдел; имя не режем.
    expect(withEmsNickPrefix("PSID | Константин Шелби | 198357", "Dep.Head PSID")).toBe(
      "PSID | Константин Шелби | 198357",
    );
    expect(withEmsNickPrefix("DI | Константин Константинов | 198357", "PSID")).toBeNull();
  });

  it("HighStaff — не должность (№101)", () => {
    expect(positionTitlesOf(who("di", "hs", "dep"))).toEqual(["Dep Head DI"]);
    expect(positionTitlesOf(who("di", "hs"))).toEqual(["HighStaff"]);
  });

  it("проверка формы", () => {
    expect(checkMemberEdit({ department: "", standing: "head" })).toMatch(/отдел/);
    expect(checkMemberEdit({ department: "XX", standing: "none" })).toMatch(/отдела/);
    expect(checkMemberEdit({ department: "PM", standing: "none", rank: "17" })).toMatch(/Ранг/);
    expect(checkMemberEdit({ department: "PM", standing: "head", rank: "12" })).toEqual({
      department: "PM",
      standing: "head",
      rank: 12,
      note: "",
    });
  });
});

describe("карточки сотрудников (№95)", () => {
  const can = (a: EmsActor, permission: "view" | "view_all" | "assign", subject: EmsActor) =>
    emsCan(a, {
      permission,
      object: "staff",
      staffMember: true,
      subject,
      subjectId: subject.discordId,
      department: [...subject.departments][0] ?? null,
    }).allowed;

  it("старший состав видит свой отдел, DI — ещё IN, руководство — всех", () => {
    for (const a of [who("pm", "instr"), who("pm", "hs")]) {
      expect(can(a, "view", who("pm"))).toBe(true);
      expect(can(a, "view", who("di"))).toBe(false);
      expect(can(a, "assign", who("pm"))).toBe(false);
    }
    expect(can(who("di", "instr"), "view", who("in"))).toBe(true);
    expect(can(who("pm"), "view", who("pm"))).toBe(false);
    for (const a of [who("acd"), who("cd")]) expect(can(a, "view", who())).toBe(true);
  });

  it("№111: весь HAD видит всех сотрудников, но не всю карточку и не правит", () => {
    const had = who("had");
    for (const s of [who("pm"), who("di", "hs"), who("cd")]) {
      expect(can(had, "view", s)).toBe(true);
      expect(can(had, "view_all", s)).toBe(false);
      expect(can(had, "assign", s)).toBe(false);
    }
    expect(can(who("pm", "hs"), "view_all", who("pm"))).toBe(true);
    expect(can(who("acd"), "view_all", who("pm"))).toBe(true);
  });

  it("меняет руководство: ACD — только нижестоящих, себя — никто", () => {
    const acd = who("acd");
    expect(can(acd, "assign", who("pm", "hs", "cur"))).toBe(true);
    expect(can(acd, "assign", who("cd"))).toBe(false);
    expect(can(acd, "assign", who("acd"))).toBe(false);
    const cd = who("cd");
    expect(can(cd, "assign", acd)).toBe(true);
    expect(can(cd, "assign", cd)).toBe(false);
  });
});

describe("места на должности (№91)", () => {
  const to = (a: EmsActor, rank: number, staff: EmsActor[]) =>
    promotionOptions(a, rank, [a, ...staff])[0]!.to;

  it("куратор и Head — по одному на отдел, Dep Head — три", () => {
    const a = who("pm", "hs");
    expect(to(a, 12, [who("pm", "hs", "cur")])).toBeNull();
    expect(to(a, 12, [who("di", "hs", "cur")])).toBe(13);
    expect(to(a, 11, [who("pm", "hs", "head")])).toBeNull();
    const deps = [who("pm", "hs", "dep"), who("pm", "hs", "dep")];
    expect(to(a, 10, deps)).toBe(11);
    expect(to(a, 10, [...deps, who("pm", "hs", "dep")])).toBeNull();
  });

  it("сам на должности — место своё", () => {
    expect(to(who("pm", "hs", "head"), 11, [])).toBe(12);
  });
});
