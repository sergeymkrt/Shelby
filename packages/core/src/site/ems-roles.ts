/**
 * Роли сайта EMS (§7.1, Ж2) и то, как они получаются из ролей Discord.
 *
 * Роли Discord на сайте не захардкожены: техадминистратор сопоставляет их ролям сайта в Ж2
 * (таблица `ems_role_map`). Одной роли Discord можно сопоставить несколько ролей сайта.
 * Должность можно привязать к отделу («Head PM») или оставить без отдела («Head»): тогда она
 * действует в отделах человека.
 *
 * Решено 2026-12-04: HighStaff — общая роль Discord «High Staff»; HighStaff отдела X — у кого
 * она есть вместе с ролью отдела X. Средний состав HAD — сотрудники отдела HAD без High Staff.
 */

export const EMS_DEPARTMENTS = ["PM", "IN", "DI", "PSID", "HAD"] as const;
export type EmsDepartment = (typeof EMS_DEPARTMENTS)[number];

export const isEmsDepartment = (value: unknown): value is EmsDepartment =>
  typeof value === "string" && (EMS_DEPARTMENTS as readonly string[]).includes(value);

/** Должности отдела: в Discord могут быть с отделом или без. */
export const EMS_POSITIONS = ["curator", "head", "dep_head", "instructor"] as const;
export type EmsPosition = (typeof EMS_POSITIONS)[number];

export const EMS_SITE_ROLES = [
  "employee",
  "department",
  "high_staff",
  "curator",
  "head",
  "dep_head",
  "instructor",
  "cd",
  "dcd",
  "acd",
  "therapist",
] as const;
export type EmsSiteRole = (typeof EMS_SITE_ROLES)[number];

export const isEmsSiteRole = (value: unknown): value is EmsSiteRole =>
  typeof value === "string" && (EMS_SITE_ROLES as readonly string[]).includes(value);

/** Как к роли сайта относится отдел: обязателен, можно указать или нельзя. */
export type DepartmentRule = "required" | "optional" | "none";

/**
 * Должность (№139, №140): обычно в Discord это одна общая роль («Куратор», «Head»), а отдел даёт роль отдела —
 * как у HighStaff. Если на сервере своя роль на каждый отдел («Head PM»), отдел указывают в строке.
 */
const POSITION_HINT =
  "Общая роль Discord — оставьте «По роли отдела»: должность действует в отделе, роль которого есть у человека.";

export const EMS_SITE_ROLE_INFO: Record<
  EmsSiteRole,
  { title: string; hint: string; department: DepartmentRule }
> = {
  employee: {
    title: "Сотрудник EMS",
    hint: "Открывает кабинет EMS. Без неё остальные роли сайта не действуют.",
    department: "none",
  },
  department: { title: "Отдел", hint: "Основной отдел: PM, IN, DI, PSID или HAD.", department: "required" },
  high_staff: {
    title: "HighStaff",
    hint: "Общая роль: HighStaff своего отдела (отделов). Без отдела — не действует.",
    department: "none",
  },
  curator: { title: "Куратор", hint: `Куратор отдела. ${POSITION_HINT}`, department: "optional" },
  head: { title: "Head", hint: `Глава отдела. ${POSITION_HINT}`, department: "optional" },
  dep_head: { title: "Dep Head", hint: `Заместитель главы отдела. ${POSITION_HINT}`, department: "optional" },
  instructor: { title: "Инструктор", hint: `Инструктор отдела. ${POSITION_HINT}`, department: "optional" },
  cd: { title: "Chief Doctor", hint: "Руководство: полный контроль.", department: "none" },
  dcd: { title: "Deputy Chief Doctor", hint: "Руководство: полный контроль.", department: "none" },
  acd: {
    title: "Assistant Chief Doctor",
    hint: "Руководство: проверка не раньше 30 минут, без форм и взысканий.",
    department: "none",
  },
  therapist: { title: "Терапевт", hint: "Квалификация, не зависит от должности.", department: "none" },
};

/** Строка сопоставления «роль Discord → роль сайта». */
export interface EmsRoleMapping {
  discordRoleId: string;
  siteRole: EmsSiteRole;
  department: EmsDepartment | null;
}

/** Ошибка в строке сопоставления или null, если строка корректна. */
export function emsMappingError(m: { siteRole: string; department: string | null }): string | null {
  if (!isEmsSiteRole(m.siteRole)) return "Нет такой роли сайта.";
  if (m.department !== null && !isEmsDepartment(m.department)) return "Нет такого отдела.";
  const rule = EMS_SITE_ROLE_INFO[m.siteRole].department;
  if (rule === "required" && m.department === null) return "Для этой роли нужен отдел.";
  if (rule === "none" && m.department !== null) return "У этой роли нет отдела.";
  return null;
}

/** Кем человек является на сайте EMS: всё, что нужно функции прав. */
export interface EmsActor {
  discordId: string;
  /** Нет на сервере EMS (ушёл или не был): прав нет, даже точечных. */
  offServer?: boolean;
  /** Роли Discord на сервере EMS: по ним действуют точечные права, выданные роли. */
  roleIds: ReadonlySet<string>;
  /** Есть роль «Сотрудник EMS». */
  employee: boolean;
  departments: ReadonlySet<EmsDepartment>;
  /** Должности по отделам: должность без отдела в Discord раскрыта на отделы человека. */
  positions: ReadonlyMap<EmsDepartment, ReadonlySet<EmsPosition>>;
  highStaff: boolean;
  cd: boolean;
  dcd: boolean;
  acd: boolean;
  therapist: boolean;
  /** Технический администратор (SITE_ADMIN_IDS). */
  admin: boolean;
}

/** Роли человека на сервере EMS → роли сайта. Не сотрудник EMS — все роли сайта пустые. */
export function resolveEmsActor(input: {
  discordId: string;
  roleIds: readonly string[];
  mappings: readonly EmsRoleMapping[];
  admin?: boolean;
  /** Нет на сервере EMS: роли не учитываются. */
  offServer?: boolean;
}): EmsActor {
  const has = new Set(input.offServer ? [] : input.roleIds);
  const mine = input.mappings.filter((m) => has.has(m.discordRoleId));
  const employee = mine.some((m) => m.siteRole === "employee");
  const own = employee ? mine : [];

  const departments = new Set<EmsDepartment>();
  for (const m of own) if (m.siteRole === "department" && m.department) departments.add(m.department);

  const positions = new Map<EmsDepartment, Set<EmsPosition>>();
  for (const m of own) {
    if (!(EMS_POSITIONS as readonly string[]).includes(m.siteRole)) continue;
    const targets = m.department ? [m.department] : [...departments];
    for (const d of targets) {
      const set = positions.get(d) ?? new Set<EmsPosition>();
      set.add(m.siteRole as EmsPosition);
      positions.set(d, set);
    }
  }

  const flag = (role: EmsSiteRole) => own.some((m) => m.siteRole === role);
  return {
    discordId: input.discordId,
    roleIds: has,
    employee,
    departments,
    positions,
    highStaff: flag("high_staff"),
    cd: flag("cd"),
    dcd: flag("dcd"),
    acd: flag("acd"),
    therapist: flag("therapist"),
    admin: input.admin ?? false,
    ...(input.offServer ? { offServer: true } : {}),
  };
}

/** Должность в отделе. */
export const holds = (actor: EmsActor, position: EmsPosition, department: EmsDepartment): boolean =>
  actor.positions.get(department)?.has(position) ?? false;

/** HighStaff этого отдела: общая роль High Staff и роль отдела. */
export const isHighStaffOf = (actor: EmsActor, department: EmsDepartment): boolean =>
  actor.highStaff && actor.departments.has(department);

/** Инструктор этого отдела. */
export const isInstructorOf = (actor: EmsActor, department: EmsDepartment): boolean =>
  holds(actor, "instructor", department);

/** Средний состав HAD: отдел HAD без High Staff. */
export const isMiddleHad = (actor: EmsActor): boolean => actor.departments.has("HAD") && !actor.highStaff;

/** CD или DCD: полный контроль. */
export const isChief = (actor: EmsActor): boolean => actor.cd || actor.dcd;

/** Руководство EMS: CD, DCD, ACD. */
export const isLeadership = (actor: EmsActor): boolean => actor.cd || actor.dcd || actor.acd;

/**
 * Страница отдела (№94): его сотрудники и должности, у IN — ещё и DI, который его ведёт; все отделы — HighStaff
 * и должности HAD, руководство.
 */
export const seesDepartment = (actor: EmsActor, department: EmsDepartment): boolean =>
  actor.admin ||
  isLeadership(actor) ||
  isSeniorOf(actor, "HAD") ||
  actor.departments.has(department) ||
  actor.positions.has(department) ||
  (department === "IN" && (actor.departments.has("DI") || actor.positions.has("DI")));

/** Старший состав отдела (№97): инструктор, Dep Head, Head, куратор или HighStaff. */
export const isSeniorOf = (actor: EmsActor, department: EmsDepartment): boolean =>
  isHighStaffOf(actor, department) || actor.positions.has(department);

const POSITION_LEVEL: Record<EmsPosition, number> = { instructor: 1, dep_head: 2, head: 3, curator: 4 };

/**
 * Ступень служебной иерархии: 0 — обычный состав, 1 — инструктор … 4 — куратор, 5 — ACD, 6 — CD/DCD.
 * HighStaff без должности — как Dep Head. С отделом — должность только в нём.
 */
export function staffLevel(actor: EmsActor, department?: EmsDepartment): number {
  if (isChief(actor)) return 6;
  if (actor.acd) return 5;
  const sets = department ? [actor.positions.get(department)] : [...actor.positions.values()];
  const held = sets.flatMap((s) => [...(s ?? [])]);
  if (held.length) return Math.max(...held.map((p) => POSITION_LEVEL[p]));
  return (department ? isHighStaffOf(actor, department) : actor.highStaff) ? 2 : 0;
}

/** Служебные страницы Д: инструктор, HighStaff, должность отдела или руководство. */
export const isEmsStaff = (actor: EmsActor): boolean =>
  actor.employee && (actor.highStaff || actor.positions.size > 0 || isLeadership(actor));

/** Интерн: только отдел IN, без должностей, HighStaff и руководства. */
export const isIntern = (actor: EmsActor): boolean =>
  actor.departments.size === 1 && actor.departments.has("IN") && !actor.admin && !isEmsStaff(actor);

/** Роли двух отделов сразу — ошибка в Discord (§7.1): доступ к обоим, предупреждение CD/DCD. */
export const hasDepartmentConflict = (actor: EmsActor): boolean => actor.departments.size > 1;

export interface UnmappedEmsRole {
  siteRole: EmsSiteRole;
  department: EmsDepartment | null;
  /** «Отдел PM», «Куратор PSID», «HighStaff». */
  title: string;
}

/**
 * Роли сайта, которым ещё не сопоставлена роль Discord (Ж2: «покажи список ролей для настройки»).
 * Отдел — по одной роли на каждый отдел; должность — общая роль (без отдела) или своя в каждом отделе: пока нет
 * ни одной, должность показана одной строкой.
 */
export function unmappedEmsRoles(
  mappings: readonly Pick<EmsRoleMapping, "siteRole" | "department">[],
): UnmappedEmsRole[] {
  const has = (role: EmsSiteRole, d: EmsDepartment | null) =>
    mappings.some((m) => m.siteRole === role && (m.department ?? null) === d);
  const out: UnmappedEmsRole[] = [];
  for (const role of EMS_SITE_ROLES) {
    const info = EMS_SITE_ROLE_INFO[role];
    if (info.department === "none") {
      if (!has(role, null)) out.push({ siteRole: role, department: null, title: info.title });
    } else if (info.department === "required") {
      for (const d of EMS_DEPARTMENTS)
        if (!has(role, d)) out.push({ siteRole: role, department: d, title: `${info.title} ${d}` });
    } else if (!has(role, null)) {
      // Ни одной строки — ждём общую роль (с ролью отдела у человека, №139); начали по отделам — недостающие.
      const perDepartment = EMS_DEPARTMENTS.filter((d) => has(role, d));
      if (!perDepartment.length) out.push({ siteRole: role, department: null, title: info.title });
      else
        for (const d of EMS_DEPARTMENTS)
          if (!has(role, d)) out.push({ siteRole: role, department: d, title: `${info.title} ${d}` });
    }
  }
  return out;
}
