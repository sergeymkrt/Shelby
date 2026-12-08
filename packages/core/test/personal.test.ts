import { describe, expect, it } from "vitest";
import { type EmsRoleMapping, needsForm, personalTools, resolveEmsActor } from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "head", siteRole: "head", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
const who = (...roles: string[]) =>
  resolveEmsActor({ discordId: "1", roleIds: ["ems", ...roles], mappings: MAP });
const form = (department: string, reportKind: string | null, staffKind: string | null = null) => ({
  slug: "x",
  department,
  rightsObject: reportKind ? "reports" : "staff",
  reportKind,
  staffKind,
});

describe("личные дела по роли", () => {
  it("CD — ничего личного, даже с отделом, HighStaff и правами техадминистратора", () => {
    for (const cd of [who("cd"), who("cd", "pm", "hs"), { ...who("cd"), admin: true }]) {
      expect(personalTools(cd, 15)).toEqual({
        chief: true,
        promotion: false,
        weekly: false,
        exams: false,
        absences: false,
        duty: false,
        therapist: false,
      });
      expect(needsForm(cd, form("PM", "weekly"), 15)).toBe(false);
    }
  });

  it("повышение — только когда есть куда", () => {
    const p = (rank: number | null, ...roles: string[]) => personalTools(who(...roles), rank).promotion;
    expect(p(8, "pm")).toBe(true);
    expect(p(9, "pm")).toBe(false);
    expect(p(3, "in")).toBe(false);
    expect(p(16, "pm", "hs")).toBe(false);
    expect(p(12, "pm", "hs")).toBe(true);
    expect(p(null, "pm")).toBe(false);
    expect(needsForm(who("pm"), form("PM", "promotion"), 8)).toBe(true);
    expect(needsForm(who("pm"), form("PM", "promotion"), 9)).toBe(false);
  });

  it("экзамены — обычному составу и инструктору", () => {
    expect(personalTools(who("pm"), 5).exams).toBe(true);
    expect(personalTools(who("pm", "instr"), 5).exams).toBe(true);
    for (const r of ["hs", "head", "acd"]) expect(personalTools(who("pm", r), 10).exams).toBe(false);
  });

  it("формы: недельник — своего отдела, техадминистратору — как его ролям", () => {
    const admin = { ...who("pm"), admin: true };
    expect(needsForm(admin, form("PM", "weekly"), 5)).toBe(true);
    expect(needsForm(admin, form("DI", "weekly"), 5)).toBe(false);
    expect(needsForm(admin, form("", "weekly"), 5)).toBe(false);
    expect(needsForm(who("pm", "hs"), form("", "weekly"), 10)).toBe(true);
    expect(needsForm(who("pm"), form("", null, "transfer"), 5)).toBe(true);
    expect(personalTools(who("in"), 1)).toMatchObject({ weekly: false, therapist: false });
  });
});
