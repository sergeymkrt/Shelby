import { describe, expect, it } from "vitest";
import {
  checkDocMeta,
  checkLicenseHolder,
  cleanFileName,
  DOC_FILE_KEY,
  DOC_LIMITS,
  docFileKind,
  type EmsActor,
  type EmsRoleMapping,
  emsCan,
  LICENSE_TERM,
  licenseExpiry,
  licenseNumber,
  licenseStatus,
  licenseTermDays,
  resolveEmsActor,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "psid", siteRole: "department", department: "PSID" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];

let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `u${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-04T12:00:00Z");

describe("лицензии", () => {
  it("номер — четыре цифры", () => {
    expect(licenseNumber(1)).toBe("0001");
    expect(licenseNumber(12345)).toBe("12345");
  });

  it("статус: отозвана важнее срока, срок — по дате", () => {
    const later = new Date(NOW.getTime() + DAY);
    expect(licenseStatus({ expiresAt: later, revokedAt: null }, NOW)).toBe("valid");
    expect(licenseStatus({ expiresAt: NOW, revokedAt: null }, NOW)).toBe("expired");
    expect(licenseStatus({ expiresAt: later, revokedAt: NOW }, NOW)).toBe("revoked");
  });

  it("срок из настройки: неверное — по умолчанию", () => {
    expect(licenseTermDays(14)).toBe(14);
    for (const v of [0, 366, 2.5, "30", null, undefined])
      expect(licenseTermDays(v)).toBe(LICENSE_TERM.default);
  });

  it("выдача — от сейчас; продление действующей — от конца срока, истёкшей — от сейчас", () => {
    expect(licenseExpiry(30, NOW).getTime()).toBe(NOW.getTime() + 30 * DAY);
    const future = new Date(NOW.getTime() + 5 * DAY);
    expect(licenseExpiry(30, NOW, future).getTime()).toBe(future.getTime() + 30 * DAY);
    const past = new Date(NOW.getTime() - 5 * DAY);
    expect(licenseExpiry(30, NOW, past).getTime()).toBe(NOW.getTime() + 30 * DAY);
  });

  it("владелец: имя, static, Discord ID необязателен", () => {
    expect(
      checkLicenseHolder({ name: "  Ivan   Petrov ", staticId: "555", discordId: "", note: " x " }),
    ).toEqual({
      name: "Ivan Petrov",
      staticId: "555",
      discordId: null,
      note: "x",
    });
    expect(checkLicenseHolder({ name: "I", staticId: "1", discordId: "", note: "" })).toMatch(/Имя/);
    expect(checkLicenseHolder({ name: "Ivan", staticId: "12a", discordId: "", note: "" })).toMatch(/Static/);
    expect(checkLicenseHolder({ name: "Ivan", staticId: "1", discordId: "123", note: "" })).toMatch(
      /Discord/,
    );
    expect(
      checkLicenseHolder({ name: "Ivan", staticId: "1", discordId: "186563271178977280", note: "" }),
    ).toMatchObject({ discordId: "186563271178977280" });
  });

  it("права: выдаёт старший состав, отзывает руководство", () => {
    const can = (a: EmsActor, permission: "assign" | "revoke") =>
      emsCan(a, { permission, object: "licenses", department: null }).allowed;
    expect(can(who("hs"), "assign")).toBe(true);
    expect(can(who("acd"), "assign")).toBe(true);
    expect(can(who("pm"), "assign")).toBe(false);
    expect(can(who("hs"), "revoke")).toBe(false);
    expect(can(who("acd"), "revoke")).toBe(true);
    expect(can(who("cd"), "revoke")).toBe(true);
  });
});

describe("документы", () => {
  it("описание: название обязательно, пробелы сжимаются", () => {
    expect(checkDocMeta({ title: "  Приказ  №1 ", description: " текст ", category: " Приказ " })).toEqual({
      title: "Приказ №1",
      description: "текст",
      category: "Приказ",
    });
    expect(checkDocMeta({ title: " ", description: "", category: "" })).toMatch(/Название/);
    expect(
      checkDocMeta({ title: "x", description: "a".repeat(DOC_LIMITS.description + 1), category: "" }),
    ).toMatch(/Описание/);
    expect(
      checkDocMeta({ title: "x", description: "", category: "a".repeat(DOC_LIMITS.category + 1) }),
    ).toMatch(/Категория/);
  });

  it("имя файла: без пути и опасных знаков, длинное обрезается с расширением", () => {
    expect(cleanFileName(["C:", "fakepath", "Приказ.pdf"].join("\\"), "pdf")).toBe("Приказ.pdf");
    expect(cleanFileName('../a"b<c>.pdf', "pdf")).toBe("abc.pdf");
    expect(cleanFileName("", "docx")).toBe("document.docx");
    const long = cleanFileName(`${"a".repeat(300)}.pdf`, "pdf");
    expect(long).toHaveLength(DOC_LIMITS.fileName);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("ключ файла и вид", () => {
    expect(DOC_FILE_KEY.test("docs/0123456789abcdef01234567.pdf")).toBe(true);
    expect(DOC_FILE_KEY.test("docs/../secret.pdf")).toBe(false);
    expect(DOC_FILE_KEY.test("forms/0123456789abcdef01234567.pdf")).toBe(false);
    expect(docFileKind("application/pdf")).toBe("pdf");
    expect(docFileKind("image/png")).toBe("image");
  });

  it("права: публикуют PSID, HighStaff, инструкторы и руководство", () => {
    const can = (a: EmsActor) =>
      emsCan(a, { permission: "publish", object: "docs", department: null }).allowed;
    expect(can(who("psid"))).toBe(true);
    expect(can(who("hs"))).toBe(true);
    expect(can(who("acd"))).toBe(true);
    expect(can(who("pm"))).toBe(false);
  });
});
