import { describe, expect, it } from "vitest";
import { canOpen, emsEntryPath, GUEST, type SiteAudience, type SiteViewer } from "../src/site";

const signedIn: SiteViewer = { ...GUEST, signedIn: true };
const ems: SiteViewer = { ...signedIn, ems: true };
const staff: SiteViewer = { ...ems, emsStaff: true };
const family: SiteViewer = { ...signedIn, family: true };
const admin: SiteViewer = { ...signedIn, admin: true };

const ALL: SiteAudience[] = [
  "public",
  "signed-in",
  "ems",
  "ems-staff",
  "ems-had",
  "family",
  "family-lead",
  "admin",
  "admin-forms",
  "admin-feedback",
];
const open = (v: SiteViewer) => ALL.filter((a) => canOpen(v, a));

describe("canOpen", () => {
  it("гость видит только публичное", () => {
    expect(open(GUEST)).toEqual(["public"]);
  });

  it("флаги без входа ничего не открывают", () => {
    expect(open({ ...GUEST, ems: true, emsStaff: true, emsHad: true, family: true, admin: true })).toEqual([
      "public",
    ]);
  });

  it("вошедший без ролей — публичное и личное", () => {
    expect(open(signedIn)).toEqual(["public", "signed-in"]);
  });

  it("сотрудник EMS — кабинет, но не служебное", () => {
    expect(open(ems)).toEqual(["public", "signed-in", "ems"]);
  });

  it("служебные роли открывают и кабинет", () => {
    expect(open({ ...signedIn, emsStaff: true })).toEqual([
      "public",
      "signed-in",
      "ems",
      "ems-staff",
      "ems-had",
    ]);
  });

  it("средний состав HAD — только служебное HAD", () => {
    expect(open({ ...ems, emsHad: true })).toEqual(["public", "signed-in", "ems", "ems-had"]);
  });

  it("семья не открывает EMS", () => {
    expect(open(family)).toEqual(["public", "signed-in", "family"]);
  });

  it("разделы админки по правам EMS — только свои", () => {
    expect(open({ ...ems, adminTools: ["forms"] })).toEqual(["public", "signed-in", "ems", "admin-forms"]);
    expect(open({ ...GUEST, adminTools: ["forms"] })).toEqual(["public"]);
  });

  it("техадминистратор открывает всё", () => {
    expect(open(admin)).toEqual(ALL);
    expect(open(staff)).not.toContain("admin");
  });
});

describe("emsEntryPath", () => {
  it("без роли EMS — Б1, сотруднику — В1", () => {
    expect(emsEntryPath(GUEST)).toBe("/ems/info");
    expect(emsEntryPath(signedIn)).toBe("/ems/info");
    expect(emsEntryPath(family)).toBe("/ems/info");
    expect(emsEntryPath(ems)).toBe("/ems/home");
    expect(emsEntryPath(admin)).toBe("/ems/home");
  });
});
