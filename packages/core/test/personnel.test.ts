import { describe, expect, it } from "vitest";
import {
  checkHelper,
  checkStaffAppointment,
  checkStaffExecution,
  checkVacancy,
  type EmsActor,
  type EmsRightsRequest,
  type EmsRoleMapping,
  emsCan,
  isQuestionVisible,
  parseFormSchema,
  POSITION_FORM,
  positionSchemaError,
  primaryDepartment,
  resolveEmsActor,
  STAFF_FORM_PRESETS,
  staffFormDepartment,
  staffRoleMismatch,
  transferCommand,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "di", siteRole: "department", department: "DI" },
  { discordRoleId: "psid", siteRole: "department", department: "PSID" },
  { discordRoleId: "had", siteRole: "department", department: "HAD" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "instr", siteRole: "instructor", department: null },
  { discordRoleId: "curator", siteRole: "curator", department: null },
  { discordRoleId: "head", siteRole: "head", department: null },
  { discordRoleId: "dep", siteRole: "dep_head", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
  { discordRoleId: "cd", siteRole: "cd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `x${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });
const can = (a: EmsActor, r: EmsRightsRequest) => emsCan(a, r).allowed;

describe("кадровые формы: пресеты и маршрут", () => {
  it("пресеты — корректные схемы; вопросы перевода видны только в своей ветке", () => {
    for (const p of STAFF_FORM_PRESETS) expect(parseFormSchema(p.schema).errors, p.slug).toEqual([]);
    const transfer = STAFF_FORM_PRESETS.find((p) => p.kind === "transfer")!.schema;
    const visible = (d: string) =>
      transfer.questions.filter((q) => isQuestionVisible(transfer, q, { department: d })).map((q) => q.id);
    expect(visible("DI")).toEqual(["department", "di_experience", "di_why", "di_timezone"]);
    expect(visible("HAD")).toEqual(["department", "had_experience", "had_why"]);
    // Ветки IN нет (§10.1).
    expect(transfer.questions[0]).toMatchObject({ options: ["PM", "DI", "PSID", "HAD"] });
  });

  it("отдел заявки: перевод — выбранный, не свой; блат — свой; переаттестация и помощь — HAD", () => {
    const pm = who("pm");
    expect(staffFormDepartment("transfer", { department: "DI" }, pm)).toBe("DI");
    expect(staffFormDepartment("transfer", { department: "PM" }, pm)).toBe("Вы уже в отделе PM.");
    expect(staffFormDepartment("transfer", { department: "IN" }, pm)).toMatch(/Выберите отдел/);
    expect(staffFormDepartment("blat", {}, pm)).toBe("PM");
    expect(staffFormDepartment("blat", {}, who())).toMatch(/роли отдела у вас нет/);
    expect(staffFormDepartment("blat", {}, who("cd"))).toBeNull();
    expect(staffFormDepartment("recert", {}, pm)).toBe("HAD");
    expect(staffFormDepartment("hs_help", {}, pm)).toBe("HAD");
    expect(staffFormDepartment("transfer_out", {}, pm)).toBeNull();
    expect(staffFormDepartment("position", { vacancy: "DI · Instructor" }, pm)).toBe("DI");
    expect(staffFormDepartment("position", { vacancy: "DI · Curator of Department" }, pm)).toBeNull();
    expect(staffFormDepartment("position", {}, pm)).toBe("Выберите вакансию.");
    expect(parseFormSchema(POSITION_FORM.schema).errors).toEqual([]);
    expect(positionSchemaError(parseFormSchema(POSITION_FORM.schema).schema)).toBeNull();
    expect(positionSchemaError({ questions: [] })).toMatch(/Верните/);
    expect(primaryDepartment(who("psid", "pm"))).toBe("PM");
  });

  it("помогавший — старший состав из списка, не сам автор", () => {
    const hs = new Set(["h1", "me"]);
    expect(checkHelper("h1", "me", hs)).toBeNull();
    expect(checkHelper("me", "me", hs)).toBe("Себя указать нельзя.");
    expect(checkHelper("z", "me", hs)).toMatch(/из списка/);
    expect(checkHelper("", "me", hs)).toMatch(/Выберите/);
  });

  it("команда /перевод — без скобок; пустая роль видна сразу", () => {
    expect(transferCommand({ userId: "1", fromRoleId: "10", toRoleId: "20", link: "https://x/r/a" })).toBe(
      "/перевод пользователь: <@1> был: <@&10> стал: <@&20> причина: https://x/r/a",
    );
    expect(transferCommand({ userId: "1", fromRoleId: null, toRoleId: "20", link: "l" })).toContain(
      "был: <ID роли не задан>",
    );
  });
});

describe("кадровые формы: права", () => {
  const r = (staffForm: EmsRightsRequest["staffForm"], extra: Partial<EmsRightsRequest> = {}) =>
    ({ permission: "approve", object: "staff", staffForm, ...extra }) as EmsRightsRequest;

  it("перевод решает целевой отдел (HighStaff, куратор) и CD/DCD; исходный HighStaff только видит", () => {
    const author = who("pm");
    const req = (p: EmsRightsRequest["permission"]) =>
      r("transfer", { permission: p, department: "DI", authorId: author.discordId, author });
    expect(can(who("di", "hs"), req("approve"))).toBe(true);
    expect(can(who("di", "curator"), req("approve"))).toBe(true);
    expect(can(who("di", "instr"), req("approve"))).toBe(false);
    expect(can(who("cd"), req("approve"))).toBe(true);
    expect(can(who("acd"), req("approve"))).toBe(false);
    const sourceHs = who("pm", "hs");
    expect(can(sourceHs, req("approve"))).toBe(false);
    expect(can(sourceHs, req("view"))).toBe(true);
    expect(can(who("psid", "hs"), req("view"))).toBe(false);
    // Исполнить одобренный перевод — те же; себя — нельзя.
    expect(
      can(who("di", "hs"), r("transfer", { permission: "assign", department: "DI", subjectId: "s" })),
    ).toBe(true);
    const self = who("di", "hs");
    expect(
      can(self, r("transfer", { permission: "assign", department: "DI", subjectId: self.discordId })),
    ).toBe(false);
  });

  it("перевод из EMS — только CD/DCD; переаттестация — HighStaff HAD; блат — HighStaff отдела", () => {
    expect(can(who("had", "hs"), r("transfer_out"))).toBe(false);
    expect(can(who("cd"), r("transfer_out"))).toBe(true);
    expect(can(who("had", "hs"), r("recert", { department: "HAD" }))).toBe(true);
    expect(can(who("pm", "hs"), r("recert", { department: "HAD" }))).toBe(false);
    expect(can(who("pm", "hs"), r("blat", { department: "PM" }))).toBe(true);
    expect(can(who("di", "hs"), r("blat", { department: "PM" }))).toBe(false);
  });

  it("вакансии и заявления на них — по должности (№89)", () => {
    const titles = {
      acd: "Assistant Chief Doctor",
      curator: "Curator of Department",
      head: "Head of Department",
      dep: "Deputy Head of Department",
      inst: "Instructor",
    };
    const managed = (...roles: string[]) =>
      Object.entries(titles)
        .filter(([key, vacancy]) => {
          const a = who(...roles);
          const open = can(a, { permission: "publish", object: "staff", department: "DI", vacancy });
          // Заявление на ACD и куратора — без отдела.
          const department = key === "acd" || key === "curator" ? null : "DI";
          expect(can(a, r("position", { department, vacancy })), `${roles.join()} ${key}`).toBe(open);
          return open;
        })
        .map(([key]) => key);
    expect(managed("di", "hs", "dep")).toEqual(["inst"]);
    expect(managed("di", "hs", "head")).toEqual(["head", "dep", "inst"]);
    expect(managed("di", "curator")).toEqual(["dep", "inst"]);
    expect(managed("acd")).toEqual(["head", "dep", "inst"]);
    expect(managed("cd")).toEqual(["acd", "curator", "head", "dep", "inst"]);
    expect(managed("di", "instr")).toEqual([]);
    expect(managed("pm", "hs", "head")).toEqual([]);
    // Своё заявление не решают; без должности права нет.
    const dep = who("di", "hs", "dep");
    expect(can(dep, r("position", { department: "DI", vacancy: titles.inst, authorId: dep.discordId }))).toBe(
      false,
    );
    expect(can(who("di", "head"), r("position", { department: "DI" }))).toBe(false);
  });

  it("помощь старшего состава: только руководство, помогавший не видит", () => {
    const helper = who("had", "hs");
    const req = r("hs_help", { department: "HAD", subjectId: helper.discordId, authorId: "a" });
    expect(can(who("had", "hs"), req)).toBe(false);
    expect(can(who("had", "hs"), { ...req, permission: "view" })).toBe(false);
    expect(can(who("acd"), req)).toBe(true);
    expect(can(who("pm", "hs"), req)).toBe(false);
    expect(can(helper, req)).toBe(false);
    expect(can(helper, { ...req, permission: "view" })).toBe(false);
    // Автор свою видит.
    const author = who("pm");
    expect(can(author, { ...req, permission: "view", authorId: author.discordId })).toBe(true);
  });

  it("подать кадровое заявление может любой сотрудник", () => {
    const pm = who("pm");
    expect(
      can(pm, { permission: "create", object: "staff", staffForm: "blat", subjectId: pm.discordId }),
    ).toBe(true);
  });
});

describe("Д5: исполнение, назначения, вакансии, сверка ролей", () => {
  it("исполнение требует ссылку на кадровый аудит", () => {
    expect(checkStaffExecution({ auditLink: "" })).toMatch(/кадрового аудита/);
    expect(checkStaffExecution({ auditLink: "https://discord.com/channels/1/2/3", note: " ok " })).toEqual({
      auditLink: "https://discord.com/channels/1/2/3",
      note: "ok",
    });
  });

  it("назначение: сотрудник из списка, отдел, должность, аудит", () => {
    const staff = new Set(["u"]);
    const base = {
      kind: "appoint",
      userId: "u",
      department: "PM",
      position: "instructor",
      auditLink: "https://a.b/c",
    };
    expect(checkStaffAppointment(base, staff)).toMatchObject({ kind: "appoint", position: "instructor" });
    expect(checkStaffAppointment({ ...base, userId: "z" }, staff)).toMatch(/из списка/);
    expect(checkStaffAppointment({ ...base, position: "boss" }, staff)).toMatch(/должность/);
    expect(checkStaffAppointment({ ...base, kind: "x" }, staff)).toMatch(/назначить или снять/);
    expect(checkStaffAppointment({ ...base, auditLink: "" }, staff)).toMatch(/аудита/);
  });

  it("вакансия: отдел и должность обязательны", () => {
    expect(checkVacancy({ department: "PM", title: " Instructor ", description: "" })).toEqual({
      department: "PM",
      title: "Instructor",
      description: "",
    });
    expect(checkVacancy({ department: "XX", title: "a" })).toMatch(/отдел/);
    expect(checkVacancy({ department: "PM", title: "" })).toMatch(/должность/);
    expect(checkVacancy({ department: "PM", title: "Санитар" })).toMatch(/из списка/);
    // №118: у IN должностей нет — его ведёт DI.
    expect(checkVacancy({ department: "IN", title: "Instructor" })).toMatch(/нет должностей/);
    const q = POSITION_FORM.schema.questions[0]!;
    expect(q.type === "select" && q.options.some((o) => o.startsWith("IN "))).toBe(false);
    expect(q.type === "select" && q.options.some((o) => o.startsWith("PM "))).toBe(true);
  });

  it("сверка ролей: перевод, назначение, снятие, уход из EMS", () => {
    const transfer = { kind: "transfer" as const, departmentFrom: "PM", departmentTo: "DI", position: null };
    expect(staffRoleMismatch(who("di"), transfer)).toEqual([]);
    expect(staffRoleMismatch(who("pm"), transfer)).toEqual(["Нет роли отдела DI", "Осталась роль отдела PM"]);
    const appoint = {
      kind: "appoint" as const,
      departmentFrom: "",
      departmentTo: "PM",
      position: "instructor",
    };
    expect(staffRoleMismatch(who("pm", "instr"), appoint)).toEqual([]);
    expect(staffRoleMismatch(who("pm"), appoint)).toEqual(["Нет роли «Инструктор PM»"]);
    expect(staffRoleMismatch(who("pm", "instr"), { ...appoint, kind: "remove" })).toEqual([
      "Осталась роль «Инструктор PM»",
    ]);
    const out = { kind: "transfer_out" as const, departmentFrom: "PM", departmentTo: "", position: null };
    expect(staffRoleMismatch(null, out)).toEqual([]);
    expect(staffRoleMismatch(who("pm"), out)).toEqual(["Роль сотрудника EMS ещё есть"]);
  });
});
