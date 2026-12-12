import { describe, expect, it } from "vitest";
import {
  type EmsActor,
  type EmsDepartment,
  type EmsGrant,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsAdminTools,
  EMS_HARD_RULES,
  emsCan,
  emsMappingError,
  hasDepartmentConflict,
  isEmsStaff,
  isMiddleHad,
  resolveEmsActor,
  staffRoleMismatch,
  unmappedEmsRoles,
} from "../src/site";

// Роли Discord тестового сервера: по одной на роль сайта, должности — без отдела.
const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "in", siteRole: "department", department: "IN" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "psid", siteRole: "department", department: "PSID" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "head", siteRole: "head", department: null },
  { discordRoleId: "dephead", siteRole: "dep_head", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "instr-had", siteRole: "instructor", department: "HAD" },
  { discordRoleId: "cd", siteRole: "cd", department: null },
  { discordRoleId: "dcd", siteRole: "dcd", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "ther", siteRole: "therapist", department: null },
];

let seq = 0;
/** Сотрудник EMS с этими ролями Discord (кроме «ems» — она добавляется сама). */
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `u${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

const can = (a: EmsActor, r: EmsRightsRequest, grants: EmsGrant[] = []) => emsCan(a, r, grants).allowed;

const ordinary = (d: string) => who(d);
const promo = (department: EmsDepartment, author = ordinary(department.toLowerCase())) => ({
  permission: "approve" as const,
  object: "reports" as const,
  reportKind: "promotion" as const,
  department,
  authorId: author.discordId,
  author,
  createdAt: new Date("2026-12-04T10:00:00Z"),
  now: new Date("2026-12-04T12:00:00Z"),
});
const weekly = (department: EmsDepartment) => ({ ...promo(department), reportKind: "weekly" as const });
const view = (department: EmsDepartment) => ({
  permission: "view" as const,
  object: "reports" as const,
  department,
  authorId: "someone",
});

describe("роли сайта из ролей Discord", () => {
  it("без роли сотрудника остальные роли не действуют", () => {
    const a = resolveEmsActor({ discordId: "1", roleIds: ["pm", "hs", "cd"], mappings: MAP });
    expect(a.employee).toBe(false);
    expect(a.departments.size).toBe(0);
    expect(a.cd).toBe(false);
    expect(isEmsStaff(a)).toBe(false);
  });

  it("должность без отдела действует в отделе человека, с отделом — только в нём", () => {
    const a = who("pm", "head", "instr-had");
    expect(a.positions.get("PM")).toEqual(new Set(["head"]));
    expect(a.positions.get("HAD")).toEqual(new Set(["instructor"]));
    expect(isEmsStaff(a)).toBe(true);
  });

  it("средний состав HAD — HAD без High Staff", () => {
    expect(isMiddleHad(who("had"))).toBe(true);
    expect(isMiddleHad(who("had", "hs"))).toBe(false);
    expect(isMiddleHad(who("pm"))).toBe(false);
  });

  it("два отдела — конфликт, доступ к обоим (§7.1)", () => {
    const a = who("pm", "di", "hs");
    expect(hasDepartmentConflict(a)).toBe(true);
    expect(can(a, promo("PM"))).toBe(true);
    expect(can(a, promo("DI"))).toBe(true);
  });

  it("проверка строки сопоставления", () => {
    expect(emsMappingError({ siteRole: "department", department: null })).toMatch(/нужен отдел/);
    expect(emsMappingError({ siteRole: "cd", department: "PM" })).toMatch(/нет отдела/);
    expect(emsMappingError({ siteRole: "head", department: null })).toBeNull();
    expect(emsMappingError({ siteRole: "head", department: "XX" })).toMatch(/отдела/);
    expect(emsMappingError({ siteRole: "boss", department: null })).toMatch(/роли/);
  });
});

describe("§7.2 отчёты", () => {
  it("обычный EMS: свои — видит и подаёт, чужие — нет", () => {
    const a = ordinary("pm");
    expect(can(a, { ...view("PM"), authorId: a.discordId })).toBe(true);
    expect(can(a, { permission: "create", object: "reports", department: "PM" })).toBe(true);
    expect(can(a, view("PM"))).toBe(false);
    expect(can(a, promo("PM"))).toBe(false);
  });

  it("инструктор: свой отдел, только обычный состав, без недельников", () => {
    const a = who("pm", "instr");
    expect(can(a, view("PM"))).toBe(true);
    expect(can(a, view("DI"))).toBe(false);
    expect(can(a, promo("PM"))).toBe(true);
    expect(can(a, promo("DI"))).toBe(false);
    expect(can(a, promo("PM", who("pm", "instr")))).toBe(false);
    expect(can(a, promo("PM", who("pm", "hs")))).toBe(false);
    expect(can(a, weekly("PM"))).toBe(false);
  });

  it("HighStaff отдела: свой отдел, повышения и недельники", () => {
    const a = who("pm", "hs");
    expect(can(a, view("PM"))).toBe(true);
    expect(can(a, view("IN"))).toBe(false);
    expect(can(a, promo("PM"))).toBe(true);
    expect(can(a, promo("PM", who("pm", "instr")))).toBe(true);
    expect(can(a, weekly("PM"))).toBe(true);
    expect(can(a, promo("IN"))).toBe(false);
  });

  it("куратор, Head и Dep Head без роли High Staff: отчёты своего отдела (№133)", () => {
    for (const position of ["curator", "head", "dephead"])
      for (const [role, d] of [
        ["had", "HAD"],
        ["pm", "PM"],
        ["psid", "PSID"],
      ] as const) {
        const a = who(role, position);
        expect(can(a, view(d))).toBe(true);
        expect(can(a, promo(d))).toBe(true);
        expect(can(a, weekly(d))).toBe(true);
        expect(can(a, weekly("DI"))).toBe(false);
      }
  });

  it("HighStaff DI: DI и IN, недельники только DI", () => {
    const a = who("di", "hs");
    expect(can(a, view("IN"))).toBe(true);
    expect(can(a, promo("IN"))).toBe(true);
    expect(can(a, promo("DI"))).toBe(true);
    expect(can(a, weekly("DI"))).toBe(true);
    expect(can(a, weekly("IN"))).toBe(false);
    expect(can(a, promo("PM"))).toBe(false);
  });

  it("весь DI проверяет повышения IN, но не свой отдел (№102)", () => {
    const a = who("di");
    expect(can(a, view("IN"))).toBe(true);
    expect(can(a, promo("IN"))).toBe(true);
    expect(can(who("di", "instr"), promo("IN"))).toBe(true);
    expect(can(who("di", "instr"), promo("DI", who("di", "instr")))).toBe(false);
    expect(can(a, view("DI"))).toBe(false);
    expect(can(a, promo("DI"))).toBe(false);
    expect(can(a, weekly("IN"))).toBe(false);
    expect(can(a, promo("PM"))).toBe(false);
  });

  it("HighStaff HAD: читает все отделы, утверждает только HAD", () => {
    const a = who("had", "hs");
    expect(can(a, view("PM"))).toBe(true);
    expect(can(a, { permission: "view_all", object: "reports" })).toBe(true);
    expect(can(a, promo("HAD"))).toBe(true);
    expect(can(a, weekly("HAD"))).toBe(true);
    expect(can(a, promo("PM"))).toBe(false);
  });

  it("средний состав HAD: читает все, проверять чужие не может", () => {
    const a = who("had");
    expect(can(a, view("PSID"))).toBe(true);
    expect(can(a, promo("PSID"))).toBe(false);
    expect(can(a, promo("HAD"))).toBe(false);
  });

  it("ACD: все отделы, но не раньше 30 минут", () => {
    const a = who("acd");
    expect(can(a, view("PM"))).toBe(true);
    expect(can(a, promo("PM"))).toBe(true);
    expect(can(a, weekly("HAD"))).toBe(true);
    const early = { ...promo("PM"), createdAt: new Date("2026-12-04T11:45:00Z") };
    expect(emsCan(a, early)).toMatchObject({ allowed: false, by: "hard" });
    expect(can(a, { ...promo("PM"), createdAt: null })).toBe(false);
  });

  it("CD/DCD: всё", () => {
    for (const a of [who("cd"), who("dcd")]) {
      expect(can(a, promo("HAD"))).toBe(true);
      expect(can(a, weekly("PM"))).toBe(true);
      expect(can(a, { permission: "override_decision", object: "reports", department: "IN" })).toBe(true);
    }
  });

  it("самопроверка запрещена; CD и DCD решают и по своему (№115), техадминистратор — всё (№138)", () => {
    const cd = who("cd");
    expect(can(cd, promo("PM", cd))).toBe(true);
    const acd = who("acd");
    expect(emsCan(acd, promo("PM", acd))).toMatchObject({ allowed: false, by: "hard" });
    const admin = resolveEmsActor({ discordId: "adm", roleIds: [], mappings: MAP, admin: true });
    expect(can(admin, promo("PM"))).toBe(true);
    expect(can(admin, { ...promo("PM"), authorId: "adm" })).toBe(true);
    // Выключил режим техадминистратора — снова как все.
    const plain = resolveEmsActor({ discordId: "adm", roleIds: ["ems", "pm", "hs"], mappings: MAP });
    expect(emsCan(plain, { ...promo("PM"), authorId: "adm" })).toMatchObject({ allowed: false, by: "hard" });
  });
});

describe("§7.3 кадровые назначения", () => {
  const staff = (permission: "assign" | "revoke", department: EmsDepartment, position: string) =>
    ({ permission, object: "staff", department, position, subjectId: "target" }) as EmsRightsRequest;

  it("CD/DCD — любые должности", () => {
    expect(can(who("cd"), staff("assign", "HAD", "head"))).toBe(true);
    expect(can(who("dcd"), staff("revoke", "PM", "curator"))).toBe(true);
  });

  it("ACD — Head, Dep Head, инструкторы, кроме Head и Dep Head HAD", () => {
    const a = who("acd");
    expect(can(a, staff("assign", "PM", "head"))).toBe(true);
    expect(can(a, staff("revoke", "PM", "instructor"))).toBe(true);
    expect(can(a, staff("assign", "PM", "curator"))).toBe(false);
    expect(emsCan(a, staff("assign", "HAD", "head"))).toMatchObject({ allowed: false, by: "hard" });
    expect(can(a, staff("assign", "HAD", "instructor"))).toBe(true);
  });

  it("куратор — Head, Dep Head, инструкторы своего отдела", () => {
    const a = who("pm", "curator");
    expect(can(a, staff("assign", "PM", "head"))).toBe(true);
    expect(can(a, staff("revoke", "PM", "dep_head"))).toBe(true);
    expect(can(a, staff("assign", "DI", "head"))).toBe(false);
  });

  it("Head — Dep Head и инструкторы своего отдела", () => {
    const a = who("pm", "head");
    expect(can(a, staff("assign", "PM", "dep_head"))).toBe(true);
    expect(can(a, staff("revoke", "PM", "instructor"))).toBe(true);
    expect(can(a, staff("assign", "PM", "head"))).toBe(false);
  });

  it("Dep Head — только назначить инструктора, снять — нет", () => {
    const a = who("pm", "dephead");
    expect(can(a, staff("assign", "PM", "instructor"))).toBe(true);
    expect(can(a, staff("revoke", "PM", "instructor"))).toBe(false);
  });

  it("Head и Dep Head HAD — только куратор HAD и CD/DCD", () => {
    expect(can(who("had", "curator"), staff("assign", "HAD", "dep_head"))).toBe(true);
    expect(can(who("had", "head"), staff("assign", "HAD", "dep_head"))).toBe(false);
    const grant: EmsGrant = {
      subject: "user",
      subjectId: "x",
      permission: "assign",
      object: "staff",
      scope: "all",
      department: null,
      effect: "allow",
    };
    const a = who("had", "head");
    expect(can(a, staff("assign", "HAD", "head"), [{ ...grant, subjectId: a.discordId }])).toBe(false);
  });

  it("себя не назначить", () => {
    const a = who("cd");
    expect(can(a, { ...staff("assign", "PM", "head"), subjectId: a.discordId })).toBe(false);
  });
});

describe("§7.4 взыскания, отпуска, документы", () => {
  const pun = (permission: EmsRightsRequest["permission"], department: EmsDepartment, extra = {}) =>
    ({ permission, object: "punishments", department, subjectId: "target", ...extra }) as EmsRightsRequest;

  it("проект взыскания: средний HAD — все отделы, HighStaff и инструкторы — свой", () => {
    expect(can(who("had"), pun("create", "PM"))).toBe(true);
    expect(can(who("pm", "hs"), pun("create", "PM"))).toBe(true);
    expect(can(who("pm", "instr"), pun("create", "PM"))).toBe(true);
    expect(can(who("pm", "instr"), pun("create", "DI"))).toBe(false);
    expect(can(who("pm"), pun("create", "PM"))).toBe(false);
  });

  it("выдать сразу и одобрить проект — HighStaff HAD и CD/DCD", () => {
    expect(can(who("had", "hs"), pun("assign", "PM"))).toBe(true);
    expect(can(who("had", "hs"), pun("approve", "PM", { authorId: "author" }))).toBe(true);
    expect(can(who("cd"), pun("assign", "PM"))).toBe(true);
    expect(can(who("had"), pun("assign", "PM"))).toBe(false);
    expect(can(who("pm", "hs"), pun("approve", "PM"))).toBe(false);
  });

  it("№97: кому можно — по отделу и иерархии", () => {
    const to = (d: EmsDepartment, subject: EmsActor, seniorSubject = false) =>
      pun("create", d, { subject, seniorSubject });
    // Средний HAD — не своему отделу, инструктору другого — можно.
    expect(can(who("had"), to("HAD", who("had")))).toBe(false);
    expect(can(who("had"), to("PM", who("had", "pm")))).toBe(false);
    expect(can(who("had"), to("PM", who("pm", "instr")))).toBe(true);
    // Инструктор и выше HAD выдаёт сразу, в HAD — нижестоящим.
    const assign = (subject: EmsActor) => pun("assign", "HAD", { subject });
    expect(can(who("had", "instr"), pun("assign", "PM", { subject: who("pm") }))).toBe(true);
    expect(can(who("had", "instr"), assign(who("had")))).toBe(true);
    expect(can(who("had", "instr"), assign(who("had", "instr")))).toBe(false);
    expect(can(who("had", "head"), assign(who("had", "instr")))).toBe(true);
    // Отдел: нижестоящим своего, DI — ещё IN.
    expect(can(who("pm", "curator"), to("PM", who("pm", "head"), true))).toBe(true);
    expect(can(who("pm", "head"), to("PM", who("pm", "curator"), true))).toBe(false);
    expect(can(who("pm", "instr"), to("PM", who("pm", "instr")))).toBe(false);
    expect(can(who("di", "instr"), to("IN", who("in")))).toBe(true);
    expect(can(who("pm", "instr"), to("IN", who("in")))).toBe(false);
    // ACD: нижестоящим, кроме HAD; сразу не выдаёт.
    expect(can(who("acd"), to("PM", who("pm", "curator"), true))).toBe(true);
    expect(can(who("acd"), to("HAD", who("had")))).toBe(false);
    expect(can(who("acd"), to("PM", who("cd"), true))).toBe(false);
    expect(can(who("acd"), pun("assign", "PM", { subject: who("pm") }))).toBe(false);
    // Снятие после отработки — HAD от инструктора.
    expect(can(who("had", "instr"), pun("review", "PM"))).toBe(true);
    expect(can(who("had"), pun("review", "PM"))).toBe(false);
  });

  it("№111: руководству — ни взысканий, ни запросов работы", () => {
    for (const a of [who("had", "hs", "curator"), who("had"), who("acd"), who("cd")])
      for (const subject of [who("cd"), who("dcd"), who("acd")]) {
        for (const permission of ["create", "assign"] as const)
          expect(can(a, pun(permission, "PM", { subject, seniorSubject: true }))).toBe(
            a.cd && subject.acd, // CD/DCD наказывают ACD
          );
        const work = { permission: "create" as const, object: "work" as const, subjectId: subject.discordId };
        expect(emsCan(a, { ...work, subject })).toMatchObject({ allowed: false, by: "hard" });
      }
    const pm = who("pm");
    const ask = {
      permission: "create" as const,
      object: "work" as const,
      subjectId: pm.discordId,
      subject: pm,
    };
    expect(can(who("had"), ask)).toBe(true);
  });

  it("старшему составу: решают CD/DCD", () => {
    const senior = { seniorSubject: true, authorId: "author" };
    expect(can(who("pm", "hs"), pun("create", "PM", senior))).toBe(false);
    expect(can(who("pm", "instr"), pun("create", "PM", senior))).toBe(false);
    expect(can(who("had"), pun("create", "PM", senior))).toBe(false);
    expect(can(who("had", "hs"), pun("create", "PM", senior))).toBe(true);
    for (const p of ["assign", "approve", "reject"] as const) {
      expect(can(who("had", "hs"), pun(p, "PM", senior))).toBe(false);
      expect(can(who("cd"), pun(p, "PM", senior))).toBe(true);
      expect(can(who("acd"), pun(p, "PM", senior))).toBe(false);
    }
  });

  it("№105: своё выданное обжалуют у автора, только если он куратор HAD", () => {
    const mine = (a: EmsActor, permission: EmsRightsRequest["permission"] = "review", subjectId = "target") =>
      can(a, pun(permission, "PM", { authorId: a.discordId, subjectId }));
    const curator = who("had", "hs", "curator");
    expect(mine(curator)).toBe(true);
    expect(mine(curator, "approve")).toBe(false);
    // №110: свой проект — одобряет, если не старшему составу.
    const approve = (a: EmsActor, seniorSubject: boolean) =>
      can(a, pun("approve", "PM", { authorId: a.discordId, seniorSubject }));
    expect(approve(curator, false)).toBe(true);
    expect(approve(curator, true)).toBe(false);
    expect(approve(who("had", "hs", "head"), false)).toBe(false);
    expect(mine(curator, "review", curator.discordId)).toBe(false);
    expect(mine(who("had", "hs", "head"))).toBe(false);
    expect(mine(who("pm", "hs", "curator"))).toBe(false);
    // №115: CD и DCD решают и по своему.
    expect(mine(who("cd"))).toBe(true);
  });

  it("обжалование — HighStaff HAD, не автор взыскания; ACD — нет", () => {
    const hs = who("had", "hs");
    expect(can(hs, pun("review", "PM", { authorId: "other" }))).toBe(true);
    expect(can(hs, pun("review", "PM", { authorId: hs.discordId }))).toBe(false);
    expect(emsCan(who("acd"), pun("review", "PM"))).toMatchObject({ allowed: false, by: "hard" });
  });

  it("свои взыскания видит сам", () => {
    const a = who("pm");
    expect(can(a, pun("view", "PM", { subjectId: a.discordId }))).toBe(true);
    expect(can(a, pun("view", "PM"))).toBe(false);
  });

  it("обычный отпуск — средний и старший HAD; отпуск HighStaff — куратор, CD/DCD", () => {
    const abs = (author: EmsActor, department: EmsDepartment) =>
      ({
        permission: "approve",
        object: "absences",
        department,
        authorId: author.discordId,
        subjectId: author.discordId,
        author,
      }) as EmsRightsRequest;
    expect(can(who("had"), abs(who("pm"), "PM"))).toBe(true);
    expect(can(who("had", "hs"), abs(who("pm"), "PM"))).toBe(true);
    expect(can(who("pm", "hs"), abs(who("pm"), "PM"))).toBe(false);
    const hsAuthor = who("pm", "hs");
    expect(can(who("had"), abs(hsAuthor, "PM"))).toBe(false);
    expect(can(who("had", "hs"), abs(hsAuthor, "PM"))).toBe(false);
    expect(can(who("had", "hs"), { ...abs(hsAuthor, "PM"), absenceBreak: true })).toBe(true);
    expect(can(who("pm", "curator"), abs(hsAuthor, "PM"))).toBe(true);
    expect(can(who("cd"), abs(hsAuthor, "PM"))).toBe(true);
    expect(can(who("pm", "hs"), { ...abs(hsAuthor, "PM"), permission: "view" })).toBe(true);
  });

  it("№90: одобренный отпуск отменяет HighStaff HAD, отпуск HighStaff — куратор и CD/DCD; свой — никто", () => {
    const rev = (author: EmsActor, department: EmsDepartment) =>
      ({
        permission: "revoke",
        object: "absences",
        department,
        authorId: author.discordId,
        subjectId: author.discordId,
        author,
      }) as EmsRightsRequest;
    const pm = { ...who("pm"), discordId: "subject" };
    const hs = { ...who("pm", "hs"), discordId: "subject" };
    expect(can(who("had", "hs"), rev(pm, "PM"))).toBe(true);
    expect(can(who("cd"), rev(pm, "PM"))).toBe(true);
    expect(can(who("had"), rev(pm, "PM"))).toBe(false);
    expect(can(who("pm", "hs"), rev(pm, "PM"))).toBe(false);
    expect(can(who("pm", "curator"), rev(hs, "PM"))).toBe(true);
    expect(can(who("cd"), rev(hs, "PM"))).toBe(true);
    expect(can(who("had", "hs"), rev(hs, "PM"))).toBe(false);
    for (const self of [who("had", "hs"), who("had", "curator"), who("cd")])
      expect(can(self, rev(self, "HAD"))).toBe(false);
  });

  it("документы: публикуют PSID, инструкторы, HighStaff, руководство; удаляют CD/DCD", () => {
    const pub = { permission: "publish", object: "docs" } as const;
    expect(can(who("psid"), pub)).toBe(true);
    expect(can(who("pm", "instr"), pub)).toBe(true);
    expect(can(who("pm", "hs"), pub)).toBe(true);
    expect(can(who("acd"), pub)).toBe(true);
    expect(can(who("pm"), pub)).toBe(false);
    expect(can(who("pm", "hs"), { permission: "delete", object: "docs" })).toBe(false);
    expect(can(who("cd"), { permission: "delete", object: "docs" })).toBe(true);
    // Шаблоны (№92): заполняет только руководство.
    const fill = { permission: "export", object: "docs" } as const;
    expect(can(who("cd"), fill)).toBe(true);
    expect(can(who("acd"), fill)).toBe(true);
    expect(can(who("pm", "hs"), fill)).toBe(false);
  });

  it("формы и нормативы отдела — куратор отдела и CD/DCD; ACD не редактирует формы", () => {
    const cfg = (department: EmsDepartment | null) =>
      ({ permission: "configure", object: "forms", department }) as EmsRightsRequest;
    expect(can(who("pm", "curator"), cfg("PM"))).toBe(true);
    expect(can(who("pm", "curator"), cfg("DI"))).toBe(false);
    expect(can(who("pm", "curator"), cfg(null))).toBe(false);
    expect(can(who("cd"), cfg(null))).toBe(true);
    expect(emsCan(who("acd"), cfg("PM"))).toMatchObject({ allowed: false, by: "hard" });
    expect(can(who("pm", "head"), cfg("PM"))).toBe(true);
    expect(can(who("pm", "head"), cfg("DI"))).toBe(false);
    expect(can(who("pm", "head"), { ...cfg("PM"), object: "reports" })).toBe(false);
  });

  it("разделы админки: CD — все четыре, куратор — формы и нормативы, Head — формы", () => {
    expect(emsAdminTools(who("cd"))).toEqual(["forms", "norms", "discord", "feedback"]);
    expect(emsAdminTools(who("pm", "curator"))).toEqual(["forms", "norms"]);
    expect(emsAdminTools(who("psid", "curator"))).toEqual(["forms", "norms", "discord"]);
    expect(emsAdminTools(who("pm", "head"))).toEqual(["forms"]);
    expect(emsAdminTools(who("acd"))).toEqual(["norms"]);
    expect(emsAdminTools(who("pm"))).toEqual([]);
  });
});

describe("§7.5 точечные права", () => {
  const base = { permission: "export", object: "reports" } as const;
  const g = (over: Partial<EmsGrant>): EmsGrant => ({
    subject: "user",
    subjectId: "x",
    permission: "export",
    object: "reports",
    scope: "all",
    department: null,
    effect: "allow",
    ...over,
  });

  it("разрешение человеку и роли; запрет сильнее разрешения", () => {
    const a = who("pm");
    expect(can(a, base)).toBe(false);
    expect(can(a, base, [g({ subjectId: a.discordId })])).toBe(true);
    expect(can(a, base, [g({ subject: "role", subjectId: "pm" })])).toBe(true);
    expect(
      can(a, base, [
        g({ subject: "role", subjectId: "pm" }),
        g({ subject: "role", subjectId: "ems", effect: "deny" }),
      ]),
    ).toBe(false);
  });

  it("человеку сильнее, чем роли", () => {
    const a = who("pm");
    const roleDeny = g({ subject: "role", subjectId: "pm", effect: "deny" });
    expect(can(a, base, [roleDeny, g({ subjectId: a.discordId })])).toBe(true);
    const hs = who("pm", "hs");
    expect(can(hs, view("PM"), [g({ subjectId: hs.discordId, permission: "view", effect: "deny" })])).toBe(
      false,
    );
  });

  it("область: свой отдел, выбранный отдел", () => {
    const a = who("pm");
    const own = g({ subjectId: a.discordId, permission: "view", scope: "own" });
    expect(can(a, view("PM"), [own])).toBe(true);
    expect(can(a, view("DI"), [own])).toBe(false);
    const di = g({ subjectId: a.discordId, permission: "view", scope: "department", department: "DI" });
    expect(can(a, view("DI"), [di])).toBe(true);
    expect(can(a, view("PM"), [di])).toBe(false);
  });

  it("нет на сервере EMS: ни ролей, ни точечных прав; техадминистратор — по списку сайта", () => {
    const gone = (admin = false) =>
      resolveEmsActor({ discordId: "gone", roleIds: ["ems", "cd"], mappings: MAP, offServer: true, admin });
    expect(gone()).toMatchObject({ employee: false, cd: false });
    expect(can(gone(), base, [g({ subjectId: "gone" }), g({ subject: "role", subjectId: "ems" })])).toBe(
      false,
    );
    expect(can(gone(true), base)).toBe(true);
  });

  it("точечное право не обходит жёсткий запрет", () => {
    const a = who("pm");
    const allow = g({ subjectId: a.discordId, permission: "approve" });
    expect(can(a, promo("PM"), [allow])).toBe(true);
    expect(can(a, promo("PM", a), [allow])).toBe(false);
  });
});

describe("изменение чужого решения (§8.2, решено 2026-12-04)", () => {
  const override = (reviewer: EmsActor, department: EmsDepartment = "PM") => ({
    permission: "override_decision" as const,
    object: "reports" as const,
    department,
    authorId: "author",
    reviewer,
  });

  it("CD/DCD меняют любое решение, в том числе куратора", () => {
    expect(can(who("cd"), override(who("pm", "curator")))).toBe(true);
    expect(can(who("dcd"), override(who("pm", "hs")))).toBe(true);
  });

  it("куратор отдела — решения своего отдела, кроме CD/DCD; чужой отдел — нет", () => {
    const curator = who("pm", "curator");
    expect(can(curator, override(who("pm", "hs")))).toBe(true);
    expect(can(curator, override(who("pm", "instr")))).toBe(true);
    expect(can(curator, override(who("cd")))).toBe(false);
    expect(can(curator, override(who("psid", "hs"), "PSID"))).toBe(false);
  });

  it("HighStaff отдела — решения не-HighStaff; решение HighStaff или куратора — нет", () => {
    const hs = who("pm", "hs");
    expect(can(hs, override(who("pm", "instr")))).toBe(true);
    expect(can(hs, override(who("pm", "hs")))).toBe(false);
    expect(can(hs, override(who("pm", "curator")))).toBe(false);
    expect(can(who("di", "hs"), override(who("pm", "instr")))).toBe(false);
  });

  it("без проверявшего и своё — нельзя", () => {
    const curator = who("pm", "curator");
    expect(can(curator, { ...override(who("pm")), reviewer: null })).toBe(false);
    expect(can(curator, { ...override(who("pm", "instr")), authorId: curator.discordId })).toBe(false);
    expect(can(who("pm", "instr"), override(who("pm")))).toBe(false);
  });

  it("заявления (forms): подаёт любой сотрудник, своё видит и правит автор", () => {
    const a = who("pm");
    expect(can(a, { permission: "create", object: "forms", department: "PM" })).toBe(true);
    expect(can(a, { permission: "view", object: "forms", authorId: a.discordId })).toBe(true);
    expect(can(a, { permission: "view", object: "forms", authorId: "other" })).toBe(false);
    expect(can(a, { permission: "approve", object: "forms", authorId: "other" })).toBe(false);
  });
});

describe("Ж2: несопоставленные роли", () => {
  it("отделы — по каждому, должность — общая или по отделам", () => {
    const all = unmappedEmsRoles([]);
    expect(all.map((r) => r.title)).toContain("Отдел PM");
    // Должность без строк — одной строкой: общая роль Discord вместе с ролью отдела (№139).
    expect(all.map((r) => r.title)).toContain("Куратор");
    expect(all.map((r) => r.title)).not.toContain("Куратор HAD");
    expect(all).toHaveLength(1 + 5 + 1 + 4 + 3 + 1);
    const some = unmappedEmsRoles([
      { siteRole: "employee", department: null },
      { siteRole: "department", department: "PM" },
      { siteRole: "curator", department: null },
      { siteRole: "head", department: "DI" },
    ]);
    const titles = some.map((r) => r.title);
    expect(titles).not.toContain("Сотрудник EMS");
    expect(titles).not.toContain("Отдел PM");
    expect(titles).toContain("Отдел IN");
    expect(titles.filter((t) => t.startsWith("Куратор"))).toEqual([]);
    expect(titles).toContain("Head PM");
    expect(titles).not.toContain("Head DI");
  });
});

describe("№141 формы для людей не из EMS", () => {
  const req = (permission: "review" | "approve" | "view", department: EmsDepartment | null = null) =>
    ({
      permission,
      object: "forms",
      department,
      outsideForm: true,
      authorId: "outsider",
    }) as EmsRightsRequest;

  it("рассматривают только CD и DCD, даже если у формы есть отдел (№144: ACD — нет)", () => {
    for (const r of ["cd", "dcd"]) expect(can(who(r), req("approve"))).toBe(true);
    expect(emsCan(who("acd"), req("review", "PSID"))).toMatchObject({ allowed: false, by: "hard" });
    expect(emsCan(who("psid", "curator"), req("review", "PSID"))).toMatchObject({
      allowed: false,
      by: "hard",
    });
    expect(can(who("pm", "hs"), req("view", "PM"))).toBe(false);
  });

  it("свою заявку автор видит", () => {
    const a = who("pm");
    expect(
      EMS_HARD_RULES.find((x) => x.id === "outside-forms")!.check(a, {
        ...req("view"),
        authorId: a.discordId,
      }),
    ).toBeNull();
  });
});

describe("приёмки 21 и 23", () => {
  it("21: куратор PM не правит формы PSID; техадминистратор — любые", () => {
    const cfg = (department: EmsDepartment) =>
      ({ permission: "configure", object: "forms", department }) as EmsRightsRequest;
    expect(can(who("pm", "curator"), cfg("PSID"))).toBe(false);
    expect(can(who("psid", "curator"), cfg("PSID"))).toBe(true);
    const admin = resolveEmsActor({ discordId: "admin", roleIds: [], mappings: MAP, admin: true });
    expect(can(admin, cfg("PSID"))).toBe(true);
    // Правка ✎ одной кнопкой «Сохранить» — MySQL-тест «контент ✎: пакет правок…».
  });

  it("23: после кадрового действия сайт показывает расхождение ролей; два отдела — конфликт", () => {
    const moved = who("pm");
    expect(
      staffRoleMismatch(moved, {
        kind: "transfer",
        departmentFrom: "PM",
        departmentTo: "PSID",
        position: null,
      }),
    ).toEqual(["Нет роли отдела PSID", "Осталась роль отдела PM"]);
    const done = who("psid");
    expect(
      staffRoleMismatch(done, {
        kind: "transfer",
        departmentFrom: "PM",
        departmentTo: "PSID",
        position: null,
      }),
    ).toEqual([]);
    expect(hasDepartmentConflict(who("pm", "psid"))).toBe(true);
    // Предупреждение CD и DCD о двух отделах — MySQL-тест «два отдела: CD и DCD получают предупреждение один раз».
  });
});
