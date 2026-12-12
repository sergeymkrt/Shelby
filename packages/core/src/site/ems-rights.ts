/**
 * Права EMS (§7.2–7.5): одна функция `emsCan`, которую сервер вызывает перед каждым действием.
 *
 * Порядок проверки:
 * 1. Жёсткие запреты — их не обходит ничто, даже техадминистратор и точечные права (решено 2026-12-04:
 *    «административного исключения» нет).
 * 2. Техадминистратор — всё остальное разрешено.
 * 3. Точечные права (Ж2): человеку сильнее, чем роли; запрет сильнее разрешения.
 * 4. Права по умолчанию — матрицы §7.2–7.4 (`EMS_DEFAULT_RULES`).
 */
import { ADMIN_TOOLS, type AdminTool } from "./access";
import {
  type EmsActor,
  type EmsDepartment,
  type EmsPosition,
  holds,
  EMS_DEPARTMENTS,
  isChief,
  isEmsDepartment,
  isHighStaffOf,
  isInstructorOf,
  isLeadership,
  isSeniorOf,
  staffLevel,
} from "./ems-roles";
import { type AbsenceSlot, givesAbsenceSlot } from "./absences";
import type { CalendarPublicScope } from "./calendar";
import { managesVacancy, type StaffFormKind } from "./personnel";

/** Справочник разрешений §7.5. */
export const EMS_PERMISSIONS = [
  "view",
  "view_all",
  "create",
  "review",
  "approve",
  "reject",
  "return_for_revision",
  "modify_own",
  "override_decision",
  "assign",
  "revoke",
  "publish",
  "delete",
  "configure",
  "export",
  "access_sensitive",
] as const;
export type EmsPermission = (typeof EMS_PERMISSIONS)[number];

/** Объекты §7.5. */
export const EMS_OBJECTS = [
  "reports",
  "forms",
  "punishments",
  "absences",
  "exams",
  "licenses",
  "docs",
  "staff",
  "events",
  "family",
  "charter",
  "prices",
  "ranks",
  "kb",
  "work",
  "checks",
  "duty",
  "qualifications",
  "ratings",
  "management",
  "truancy",
] as const;
export type EmsObject = (typeof EMS_OBJECTS)[number];

export const isEmsPermission = (v: unknown): v is EmsPermission =>
  typeof v === "string" && (EMS_PERMISSIONS as readonly string[]).includes(v);
export const isEmsObject = (v: unknown): v is EmsObject =>
  typeof v === "string" && (EMS_OBJECTS as readonly string[]).includes(v);

export const EMS_PERMISSION_TITLE: Record<EmsPermission, string> = {
  view: "смотреть",
  view_all: "смотреть всё",
  create: "создавать",
  review: "рассматривать",
  approve: "одобрять",
  reject: "отклонять",
  return_for_revision: "возвращать на доработку",
  modify_own: "править своё",
  override_decision: "менять решение",
  assign: "назначать / выдавать",
  revoke: "снимать",
  publish: "публиковать",
  delete: "удалять",
  configure: "настраивать",
  export: "выгружать",
  access_sensitive: "видеть скрытое",
};

export const EMS_OBJECT_TITLE: Record<EmsObject, string> = {
  reports: "отчёты",
  forms: "формы",
  punishments: "взыскания",
  absences: "отпуска и перерывы",
  exams: "экзамены",
  licenses: "лицензии",
  docs: "документы",
  staff: "кадры",
  events: "события",
  family: "семья",
  charter: "устав",
  prices: "прейскурант",
  ranks: "ранги",
  kb: "база знаний",
  work: "контроль работы",
  checks: "проверки PSID",
  duty: "дежурства",
  qualifications: "квалификации",
  ratings: "рейтинги, премии, доска почёта",
  management: "панель руководства и служебный аудит",
  truancy: "проверка на прогулы",
};

/** Решения по чужому объекту: самому себе их принимать нельзя. */
const DECISIONS: ReadonlySet<EmsPermission> = new Set([
  "review",
  "approve",
  "reject",
  "return_for_revision",
  "override_decision",
]);

/** Что человек хочет сделать и с чем. Поля объекта — те, что известны; неизвестное не даёт права. */
export interface EmsRightsRequest {
  permission: EmsPermission;
  object: EmsObject;
  /** Отдел объекта; null — общий (устав, общие нормативы). */
  department?: EmsDepartment | null;
  /** Автор объекта: подал отчёт, выдал взыскание, подал заявку. */
  authorId?: string | null;
  /** Роли автора: инструктор не проверяет инструкторов, отпуск HighStaff согласуют иначе. */
  author?: EmsActor | null;
  /** Взыскание старшему составу (объект punishments). */
  seniorSubject?: boolean;
  /** Проект взыскания за неявку на брифинг (№119): одобряет любой старший состав HAD и руководство, даже свой. */
  fromBriefing?: boolean;
  /** Проект выговора по проверке на прогулы: одобряют Dep Head, Head, куратор HAD и руководство, даже свой. */
  fromTruancy?: boolean;
  /** Кому взыскание или запрос работы: его отдел и ступень иерархии (№97, №111). Не указан — право вообще. */
  subject?: EmsActor | null;
  /** База знаний: раздел инструкторов или HighStaff (без отдела, но не общий). */
  kbStaff?: "inst" | "hs" | null;
  /** Перерыв, а не отпуск (объект absences). */
  absenceBreak?: boolean;
  /** Отпуск: какой этап согласования (№96). */
  absenceSlot?: AbsenceSlot | null;
  /** О ком объект: наказанный, отпускник, назначаемый. */
  subjectId?: string | null;
  /** Вид отчёта (§7.2): на повышение или недельник. */
  reportKind?: "promotion" | "weekly";
  /** Должность, которую назначают или снимают (§7.3). */
  position?: EmsPosition;
  /** Организатор брифинга или инициатор запроса работы (Д6): сверка по ID, не по имени. */
  organizerId?: string | null;
  /** Карточка сотрудника (№91, №95): посмотреть (view) или сменить отдел, должность, ранг (assign). */
  staffMember?: boolean;
  /** Кадровая форма (Д5): перевод, перевод из EMS, переаттестация, блат, помощь старшего состава. */
  staffForm?: StaffFormKind;
  /** Должность вакансии или заявления на неё (№89). */
  vacancy?: string;
  /** Назначить или снять руководство в карточке сотрудника: ACD, DCD или CD (object staff). */
  leadership?: "acd" | "dcd" | "cd";
  /** Форма для тех, кто не в EMS (восстановление, перевод из другой фракции, трудоустройство): решает руководство (№141). */
  outsideForm?: boolean;
  /** Видимость события календаря (А2): отдел (`department`), весь EMS или открытое. */
  eventScope?: CalendarPublicScope;
  /** Кто принял решение, которое хотят изменить (override_decision, §8.2). */
  reviewer?: EmsActor | null;
  /** Когда объект создан: ACD рассматривает не раньше 30 минут. */
  createdAt?: Date | null;
  now?: Date;
}

/** Точечное право (Ж2): человеку (Discord ID) или роли Discord. */
export interface EmsGrant {
  subject: "user" | "role";
  subjectId: string;
  permission: EmsPermission;
  object: EmsObject;
  /** own — отделы того, кому выдано; department — указанный отдел; all — все. */
  scope: "own" | "department" | "all";
  department: EmsDepartment | null;
  effect: "allow" | "deny";
}

export type EmsDecision =
  | { allowed: true; by: "admin" | "grant" | "default"; reason: string }
  | { allowed: false; by: "hard" | "grant" | "default"; reason: string };

/** Минут после подачи, раньше которых ACD не рассматривает (§7.2). */
export const ACD_REVIEW_DELAY_MINUTES = 30;

// ---------------- Жёсткие запреты ----------------

interface HardRule {
  id: string;
  text: string;
  /** Текст отказа или null — правило не сработало. */
  check: (a: EmsActor, r: EmsRightsRequest) => string | null;
}

/**
 * Куратор HAD решает по взысканию, которое создал сам: обжалование (№105) и одобрение проекта не старшему
 * составу (№110) — выдать его сразу он и так может. По взысканию себе — нет.
 */
const ownPunishmentByHadCurator = (a: EmsActor, r: EmsRightsRequest) =>
  r.object === "punishments" &&
  (r.permission === "review" || (r.permission === "approve" && r.seniorSubject === false)) &&
  r.subjectId !== a.discordId &&
  holds(a, "curator", "HAD");

/** Проект за неявку на брифинг решает и тот, кто проводил брифинг (№119), — но не по взысканию себе. */
const ownBriefingPunishment = (a: EmsActor, r: EmsRightsRequest) =>
  r.object === "punishments" &&
  r.fromBriefing === true &&
  (r.permission === "approve" || r.permission === "reject") &&
  r.subjectId !== a.discordId &&
  (isLeadership(a) || seniorHad(a));

/** Старший состав HAD для проверки на прогулы: Dep Head, Head, куратор. */
const hadLead = (a: EmsActor) =>
  holds(a, "dep_head", "HAD") || holds(a, "head", "HAD") || holds(a, "curator", "HAD");

/**
 * Проверка на прогулы: куратор HAD и руководство рассматривают и свои отчёты; проект выговора по ней
 * одобряют и тот, кто проверял (старший состав HAD, руководство), — но не выговор себе.
 */
const ownTruancy = (a: EmsActor, r: EmsRightsRequest) =>
  (r.object === "truancy" && (isLeadership(a) || holds(a, "curator", "HAD"))) ||
  (r.object === "punishments" &&
    r.fromTruancy === true &&
    (r.permission === "approve" || r.permission === "reject") &&
    r.subjectId !== a.discordId &&
    (isLeadership(a) || hadLead(a)));

export const EMS_HARD_RULES: readonly HardRule[] = [
  {
    id: "self-decision",
    text: "Нельзя проверять, одобрять, отклонять и менять решение по своему: своему отчёту, своему взысканию, своей заявке. Исключения: CD и DCD решают и по своему, кроме своего экзамена (№115); проект за неявку на брифинг решает и проводивший его (№119); куратор HAD рассматривает обжалование взыскания, которое выдал сам, и одобряет свой проект не старшему составу (№105, №110); отчёт о проверке на прогулы рассматривают свой куратор HAD и руководство, выговор по ней одобряет и автор проверки.",
    check: (a, r) =>
      DECISIONS.has(r.permission) &&
      !(isChief(a) && r.object !== "exams") &&
      !ownBriefingPunishment(a, r) &&
      !ownTruancy(a, r) &&
      !ownPunishmentByHadCurator(a, r) &&
      (r.authorId === a.discordId || r.subjectId === a.discordId)
        ? "Решение по своему объекту принимает другой человек."
        : null,
  },
  {
    id: "self-staff",
    text: "Нельзя назначить, снять или наказать самого себя.",
    check: (a, r) =>
      (r.permission === "assign" || r.permission === "revoke") && r.subjectId === a.discordId
        ? "Нельзя назначить, снять или наказать самого себя."
        : null,
  },
  {
    id: "leadership-subject",
    text: "Руководству (CD, DCD, ACD) нельзя выдать взыскание и у него нельзя запросить работу (№111). Исключение: CD и DCD выдают взыскание ACD.",
    check: (a, r) => {
      if (!r.subject || !isLeadership(r.subject)) return null;
      if (r.object === "punishments" && (r.permission === "create" || r.permission === "assign"))
        return isChief(a) && !isChief(r.subject) ? null : "Руководству взыскания не выдают.";
      if (r.object === "work" && r.permission === "create") return "У руководства работу не запрашивают.";
      return null;
    },
  },
  {
    id: "acd-30-minutes",
    text: `ACD рассматривает отчёты не раньше ${ACD_REVIEW_DELAY_MINUTES} минут после подачи.`,
    check: (a, r) => {
      if (!a.acd || isChief(a) || a.admin) return null;
      if ((r.object !== "reports" && r.object !== "work") || !DECISIONS.has(r.permission)) return null;
      if (!r.createdAt) return "Неизвестно, когда подан отчёт: ACD рассматривать не может.";
      const minutes = ((r.now ?? new Date()).getTime() - r.createdAt.getTime()) / 60_000;
      return minutes < ACD_REVIEW_DELAY_MINUTES
        ? `ACD рассматривает отчёт не раньше ${ACD_REVIEW_DELAY_MINUTES} минут после подачи.`
        : null;
    },
  },
  {
    id: "acd-no-forms-punishments",
    text: "ACD не редактирует формы и не рассматривает взыскания (кроме выговоров по проверке на прогулы).",
    check: (a, r) => {
      if (!a.acd || isChief(a) || a.admin) return null;
      if (r.object === "punishments" && r.fromTruancy === true) return null;
      if (r.object === "forms" && r.permission === "configure") return "ACD не редактирует формы.";
      if (r.object === "punishments" && (DECISIONS.has(r.permission) || r.permission === "assign"))
        return "ACD не рассматривает взыскания.";
      return null;
    },
  },
  {
    id: "outside-forms",
    text: "Заявления людей не из EMS (форма «Вошёл через Discord, но не состоит в EMS») рассматривают только CD и DCD (№141, №144: ACD — нет).",
    check: (a, r) =>
      r.outsideForm === true &&
      (DECISIONS.has(r.permission) || (r.permission === "view" && r.authorId !== a.discordId)) &&
      !isChief(a)
        ? "Заявления людей не из EMS рассматривают CD и DCD."
        : null,
  },
  {
    id: "leadership-staff",
    text: "Руководство в карточке сотрудника ставят и снимают: ACD — CD и DCD, DCD и CD — только CD (и техадминистратор).",
    check: (a, r) =>
      r.object === "staff" &&
      (r.permission === "assign" || r.permission === "revoke") &&
      !!r.leadership &&
      !(a.cd || (a.dcd && r.leadership === "acd"))
        ? r.leadership === "acd"
          ? "ACD ставят и снимают CD и DCD."
          : "DCD и CD ставит и снимает только CD."
        : null,
  },
  {
    id: "had-head",
    text: "Head и Dep Head HAD назначают и снимают только куратор HAD и CD/DCD.",
    check: (a, r) =>
      r.object === "staff" &&
      (r.permission === "assign" || r.permission === "revoke") &&
      r.department === "HAD" &&
      (r.position === "head" || r.position === "dep_head") &&
      !(isChief(a) || holds(a, "curator", "HAD"))
        ? "Head и Dep Head HAD назначают и снимают только куратор HAD и CD/DCD."
        : null,
  },
];

// ---------------- Права по умолчанию (§7.2–7.4) ----------------

interface DefaultRule {
  id: string;
  /** Раздел ТЗ — для страницы «Права по умолчанию». */
  source: string;
  text: string;
  allows: (a: EmsActor, r: EmsRightsRequest) => boolean;
}

const dept = (r: EmsRightsRequest): EmsDepartment | null =>
  r.department && isEmsDepartment(r.department) ? r.department : null;
const inHad = (a: EmsActor) => a.departments.has("HAD");
/** Отдел DI, любой состав: ведёт интернов — экзамены и отчёты на повышение (№102). */
const inDi = (a: EmsActor) => a.departments.has("DI") || a.positions.has("DI");
/** Старший состав HAD, начиная с инструктора (№97). */
const seniorHad = (a: EmsActor) => isSeniorOf(a, "HAD");
/** Взыскание по иерархии отдела: наказуемый ниже. Не указан — только не старшему составу. */
const outranks = (a: EmsActor, r: EmsRightsRequest, d: EmsDepartment) =>
  r.subject ? staffLevel(a, d) > staffLevel(r.subject) : !r.seniorSubject;
const ofHad = (r: EmsRightsRequest) => dept(r) === "HAD" || (!!r.subject && inHad(r.subject));
/** Старший состав HAD наказывает всех, в своём отделе — только нижестоящих. */
const hadMayPunish = (a: EmsActor, r: EmsRightsRequest) =>
  seniorHad(a) && (!r.subject || !ofHad(r) || outranks(a, r, "HAD"));
const isPromotionDecision = (r: EmsRightsRequest) =>
  r.object === "reports" &&
  r.reportKind === "promotion" &&
  ["review", "approve", "reject", "return_for_revision"].includes(r.permission);
const isWeeklyDecision = (r: EmsRightsRequest) =>
  r.object === "reports" &&
  r.reportKind === "weekly" &&
  ["review", "approve", "reject", "return_for_revision"].includes(r.permission);
/**
 * Проверяет отчёты отдела: его HighStaff, Dep Head, Head или куратор. Должность важна и сама: роль High Staff
 * в Discord могли не выдать (№133).
 */
const leadsReports = (a: EmsActor, d: EmsDepartment) =>
  isHighStaffOf(a, d) || holds(a, "dep_head", d) || holds(a, "head", d) || holds(a, "curator", d);
const isInstructor = (a: EmsActor) => [...a.positions.values()].some((s) => s.has("instructor"));
const isOwn = (a: EmsActor, r: EmsRightsRequest) => r.authorId === a.discordId || r.subjectId === a.discordId;
/** Автор отчёта — обычный состав: не инструктор и не HighStaff. Неизвестный автор — не обычный. */
const ordinaryAuthor = (r: EmsRightsRequest) => !!r.author && !r.author.highStaff && !r.author.positions.size;

export const EMS_DEFAULT_RULES: readonly DefaultRule[] = [
  {
    id: "chief",
    source: "§7.2",
    text: "CD и DCD: всё по EMS (полный контроль), кроме жёстких запретов. Семья — не EMS.",
    allows: (a, r) => isChief(a) && r.object !== "family",
  },
  {
    id: "own",
    source: "§7.2, §7.4",
    text: "Своё: смотреть свои отчёты, взыскания, отпуска и заявления; править то, что подал сам. Отчёт о помощи старшего состава помогавший не видит.",
    allows: (a, r) =>
      ["reports", "punishments", "absences", "forms", "work", "exams", "duty", "staff"].includes(r.object) &&
      ((r.permission === "view" && (r.staffForm === "hs_help" ? r.authorId === a.discordId : isOwn(a, r))) ||
        (r.permission === "modify_own" && r.authorId === a.discordId)),
  },
  {
    id: "create-own",
    source: "§7.2, §7.4",
    text: "Любой сотрудник подаёт свои отчёты, заявления (и кадровые), заявки на отпуск или перерыв, записывается на экзамен и отмечает свои дежурства.",
    allows: (a, r) =>
      r.permission === "create" &&
      ["reports", "absences", "forms", "work", "exams", "duty", "staff"].includes(r.object) &&
      (r.subjectId == null || r.subjectId === a.discordId),
  },
  {
    id: "reports-view",
    source: "§7.2",
    text: "Отчёты читают: инструктор, HighStaff, Dep Head, Head и куратор — своего отдела, весь DI — ещё IN, весь HAD и ACD — все отделы.",
    allows: (a, r) => {
      if (r.object !== "reports") return false;
      if (r.permission === "view_all") return inHad(a) || a.acd;
      if (r.permission !== "view") return false;
      const d = dept(r);
      if (inHad(a) || a.acd) return true;
      if (!d) return false;
      return isInstructorOf(a, d) || leadsReports(a, d) || (d === "IN" && inDi(a));
    },
  },
  {
    id: "promotion-instructor",
    source: "§7.2",
    text: "Инструктор принимает и отклоняет отчёты на повышение обычного состава своего отдела (не инструкторов и не HighStaff).",
    allows: (a, r) => {
      const d = dept(r);
      return isPromotionDecision(r) && !!d && isInstructorOf(a, d) && ordinaryAuthor(r);
    },
  },
  {
    id: "promotion-high-staff",
    source: "§7.2, №102",
    text: "HighStaff, Dep Head, Head и куратор принимают и отклоняют отчёты на повышение своего отдела; отчёты IN — ещё весь отдел DI.",
    allows: (a, r) => {
      const d = dept(r);
      return isPromotionDecision(r) && !!d && (leadsReports(a, d) || (d === "IN" && inDi(a)));
    },
  },
  {
    id: "weekly-high-staff",
    source: "§7.2",
    text: "Недельники рассматривают HighStaff, Dep Head, Head и куратор своего отдела. Инструкторы недельники не рассматривают.",
    allows: (a, r) => {
      const d = dept(r);
      return isWeeklyDecision(r) && !!d && leadsReports(a, d);
    },
  },
  {
    id: "reports-acd",
    source: "§7.2",
    text: "ACD проверяет отчёты всех отделов (не раньше 30 минут после подачи — жёсткий запрет).",
    allows: (a, r) => a.acd && (isPromotionDecision(r) || isWeeklyDecision(r)),
  },
  {
    id: "punishments-view",
    source: "§7.4",
    text: "Взыскания видят: весь HAD — все отделы, старший состав — своего отдела, DI — ещё IN.",
    allows: (a, r) => {
      if (r.object !== "punishments" || r.permission !== "view") return false;
      const d = dept(r);
      return inHad(a) || seniorHad(a) || (!!d && (isSeniorOf(a, d) || (d === "IN" && isSeniorOf(a, "DI"))));
    },
  },
  {
    id: "punishments-draft",
    source: "№97",
    text: "Проект взыскания создают: старший состав HAD — всем (в HAD — нижестоящим); средний состав HAD — IN, среднему составу и инструкторам, кроме HAD; старший состав отдела (инструктор и выше) — нижестоящим своего отдела, DI — ещё IN; ACD — нижестоящим, кроме HAD.",
    allows: (a, r) => {
      if (r.object !== "punishments" || r.permission !== "create") return false;
      const d = dept(r);
      if (seniorHad(a)) return hadMayPunish(a, r);
      if (a.acd) return !ofHad(r) && (!r.subject || staffLevel(r.subject) < staffLevel(a));
      if (inHad(a) && !r.seniorSubject && !ofHad(r)) return true;
      if (!d || d === "HAD") return false;
      if (isSeniorOf(a, d)) return outranks(a, r, d);
      return d === "IN" && isSeniorOf(a, "DI") && outranks(a, r, "DI");
    },
  },
  {
    id: "punishments-had",
    source: "§7.4",
    text: "Старший состав HAD (инструктор и выше) выдаёт взыскание сразу, одобряет и отклоняет проекты — кроме взысканий старшему составу, их решают CD/DCD; рассматривает отработку и обжалование (выданного собой — только куратор HAD), отменяет действующее.",
    allows: (a, r) =>
      r.object === "punishments" &&
      seniorHad(a) &&
      (["review", "return_for_revision", "revoke"].includes(r.permission) ||
        (!r.seniorSubject &&
          ["assign", "approve", "reject"].includes(r.permission) &&
          (r.permission !== "assign" || hadMayPunish(a, r)))),
  },
  {
    id: "punishments-briefing",
    source: "№119",
    text: "Проект за неявку на брифинг одобряют и отклоняют старший состав HAD и руководство — любому сотруднику, даже если брифинг проводили они сами.",
    allows: (a, r) =>
      r.object === "punishments" &&
      r.fromBriefing === true &&
      (r.permission === "approve" || r.permission === "reject") &&
      (isLeadership(a) || seniorHad(a)),
  },
  {
    id: "punishments-truancy",
    source: "Прогулы",
    text: "Проект выговора по проверке на прогулы одобряют и отклоняют Dep Head, Head и куратор HAD и руководство — даже если проверку проводили они сами.",
    allows: (a, r) =>
      r.object === "punishments" &&
      r.fromTruancy === true &&
      (r.permission === "approve" || r.permission === "reject") &&
      (isLeadership(a) || hadLead(a)),
  },
  {
    id: "truancy-use",
    source: "Прогулы",
    text: "Проверку на прогулы видят, бронируют маршруты и сдают отчёты весь отдел HAD и руководство; свою бронь отменяет автор.",
    allows: (a, r) =>
      r.object === "truancy" &&
      (inHad(a) || isLeadership(a)) &&
      (r.permission === "view" ||
        r.permission === "create" ||
        (r.permission === "modify_own" && r.authorId === a.discordId)),
  },
  {
    id: "truancy-review",
    source: "Прогулы",
    text: "Отчёты о проверке на прогулы рассматривают: Dep Head и Head HAD — обычных сотрудников, куратор HAD — всех, кроме руководства (и свои), руководство — все. Менять решение в архиве — куратор HAD и руководство.",
    allows: (a, r) => {
      if (r.object !== "truancy") return false;
      const decide = ["review", "approve", "reject"].includes(r.permission);
      if (!decide && r.permission !== "override_decision") return false;
      if (isLeadership(a)) return true;
      const author = r.author;
      if (!author) return false;
      if (holds(a, "curator", "HAD")) return !isLeadership(author);
      return decide && hadLead(a) && !hadLead(author) && !isLeadership(author);
    },
  },
  {
    id: "truancy-configure",
    source: "Прогулы",
    text: "Маршруты и настройки проверки на прогулы правят куратор HAD и руководство; они же отменяют чужую бронь.",
    allows: (a, r) =>
      r.object === "truancy" &&
      (r.permission === "configure" || r.permission === "revoke") &&
      (isLeadership(a) || holds(a, "curator", "HAD")),
  },
  {
    id: "absences-view",
    source: "§7.4",
    text: "Отпуска и перерывы видят: весь HAD — все отделы, HighStaff — своего отдела.",
    allows: (a, r) => {
      if (r.object !== "absences" || r.permission !== "view") return false;
      const d = dept(r);
      return inHad(a) || (!!d && isHighStaffOf(a, d));
    },
  },
  {
    id: "absences-review",
    source: "§7.4",
    text: "Отпуск (№96): IN и средний состав — HAD; средний состав HAD — старший состав HAD; инструктор HAD — Dep Head, Head или куратор HAD; инструктор отдела — Dep Head, Head или куратор отдела, потом HAD; Dep Head и Head — куратор отдела, потом CD/DCD; куратор и ACD — CD/DCD. Перерыв — HAD; перерыв HighStaff — HighStaff HAD, куратор отдела и CD/DCD.",
    allows: (a, r) => {
      if (r.object !== "absences" || !["review", "approve", "reject"].includes(r.permission)) return false;
      if (!r.author) return false;
      if (r.absenceSlot) return givesAbsenceSlot(a, r.absenceSlot, dept(r));
      if (!r.author.highStaff) return inHad(a);
      const d = dept(r);
      return (!!r.absenceBreak && isHighStaffOf(a, "HAD")) || (!!d && holds(a, "curator", d));
    },
  },
  {
    id: "absences-revoke",
    source: "№90",
    text: "Одобренный отпуск отменяет с причиной HighStaff HAD; отпуск HighStaff — куратор отдела и CD/DCD. Свой — нельзя.",
    allows: (a, r) => {
      if (r.object !== "absences" || r.permission !== "revoke" || !r.author) return false;
      if (!r.author.highStaff) return isHighStaffOf(a, "HAD");
      const d = dept(r);
      return !!d && holds(a, "curator", d);
    },
  },
  {
    id: "duty-view",
    source: "Д9",
    text: "Кто сейчас дежурит — видит любой сотрудник EMS.",
    allows: (a, r) => r.object === "duty" && r.permission === "view" && a.employee,
  },
  {
    id: "duty-view-all",
    source: "Д9",
    text: "Историю дежурств сотрудников видят HAD и ACD — всех, HighStaff и инструкторы — своего отдела.",
    allows: (a, r) => {
      if (r.object !== "duty" || r.permission !== "view_all") return false;
      if (inHad(a) || a.acd) return true;
      const d = dept(r);
      return !!d && (isHighStaffOf(a, d) || isInstructorOf(a, d));
    },
  },
  {
    id: "duty-fix",
    source: "Д9",
    text: "Время дежурства исправляют HAD и HighStaff отдела сотрудника, с причиной.",
    allows: (a, r) => {
      if (r.object !== "duty" || r.permission !== "override_decision") return false;
      const d = dept(r);
      return inHad(a) || (!!d && isHighStaffOf(a, d));
    },
  },
  {
    id: "duty-stop",
    source: "№117",
    text: "Снять сотрудника с идущего дежурства (с причиной) могут руководство, HighStaff HAD и HighStaff отдела сотрудника.",
    allows: (a, r) => {
      if (r.object !== "duty" || r.permission !== "revoke") return false;
      const d = dept(r);
      return isChief(a) || a.acd || isHighStaffOf(a, "HAD") || (!!d && isHighStaffOf(a, d));
    },
  },
  {
    id: "qualifications-view",
    source: "Д10",
    text: "Кто терапевт — видит любой сотрудник EMS.",
    allows: (a, r) => r.object === "qualifications" && r.permission === "view" && a.employee,
  },
  {
    id: "qualifications-manage",
    source: "Д10",
    text: "Квалификацию «Терапевт» выдают и отзывают куратор PSID и CD/DCD; страницу терапевта правит куратор PSID.",
    allows: (a, r) =>
      r.object === "qualifications" &&
      ["assign", "revoke", "configure"].includes(r.permission) &&
      holds(a, "curator", "PSID"),
  },
  {
    id: "outside-forms",
    source: "№141, №144",
    text: "Заявления людей не из EMS (восстановление, перевод из другой фракции, трудоустройство) рассматривают CD и DCD.",
    allows: (a, r) =>
      r.outsideForm === true && (DECISIONS.has(r.permission) || r.permission === "view") && isChief(a),
  },
  {
    id: "forms-psid-curator",
    source: "Д10",
    text: "Заявления отдела PSID (квалификация «Терапевт») рассматривает куратор PSID.",
    allows: (a, r) =>
      r.object === "forms" &&
      r.department === "PSID" &&
      ["view", "review", "approve", "reject", "return_for_revision"].includes(r.permission) &&
      holds(a, "curator", "PSID"),
  },
  {
    id: "staff-forms",
    source: "Д5, §10.1",
    text: "Кадровые заявления: перевод — HighStaff и куратор отдела, куда переводятся (исходный отдел видит); переаттестация — HighStaff HAD; блат — HighStaff отдела сотрудника; помощь старшего состава — руководство; перевод из EMS — CD/DCD; на должность — те же, кто открывает вакансию на неё. Одобренный перевод исполняют те же, кто его рассматривает.",
    allows: (a, r) => {
      if (r.object !== "staff" || !r.staffForm) return false;
      const d = dept(r);
      const decide = ["view", "review", "approve", "reject", "return_for_revision"].includes(r.permission);
      switch (r.staffForm) {
        case "transfer": {
          const target = !!d && (isHighStaffOf(a, d) || holds(a, "curator", d));
          if (decide || r.permission === "assign") return target;
          return false;
        }
        case "position":
          return decide && !!d && managesVacancy(a, d, r.vacancy ?? "");
        case "recert":
          return decide && isHighStaffOf(a, "HAD");
        case "blat":
          return decide && !!d && isHighStaffOf(a, d);
        case "hs_help":
          return decide && isLeadership(a);
        default:
          return false;
      }
    },
  },
  {
    id: "staff-transfer-source",
    source: "§10.1",
    text: "Заявление на перевод видит HighStaff отдела, из которого переводятся.",
    allows: (a, r) =>
      r.object === "staff" &&
      r.staffForm === "transfer" &&
      r.permission === "view" &&
      !!r.author &&
      [...r.author.departments].some((x) => isHighStaffOf(a, x)),
  },
  {
    id: "vacancies",
    source: "В2, §11.3, №89",
    text: "Вакансии открывают и закрывают: на инструктора — Dep Head, Head и куратор отдела и ACD; на Dep Head — Head и куратор отдела и ACD; на Head — Head отдела и ACD; на ACD и куратора — только CD/DCD.",
    allows: (a, r) => {
      const d = dept(r);
      return (
        r.object === "staff" &&
        !r.staffForm &&
        r.permission === "publish" &&
        !!d &&
        managesVacancy(a, d, r.vacancy ?? "")
      );
    },
  },
  {
    id: "ratings-view",
    source: "Д7",
    text: "Рейтинг отдела видят сотрудники этого отдела и старший состав: HighStaff, куратор отдела, руководство.",
    allows: (a, r) => {
      if (r.object !== "ratings" || r.permission !== "view") return false;
      const d = dept(r);
      return !!d && (a.departments.has(d) || a.highStaff || holds(a, "curator", d) || isLeadership(a));
    },
  },
  {
    id: "ratings-premiums",
    source: "Д7",
    text: "Премии: места по отделам, ручные исключения, утверждение и экспорт, недели во фракции — руководство (CD/DCD/ACD).",
    allows: (a, r) =>
      r.object === "ratings" && ["configure", "approve", "export"].includes(r.permission) && isLeadership(a),
  },
  {
    id: "ratings-honor",
    source: "В6",
    text: "Победителя недели на доску почёта выбирает куратор отдела (и CD/DCD).",
    allows: (a, r) => {
      const d = dept(r);
      return r.object === "ratings" && r.permission === "publish" && !!d && holds(a, "curator", d);
    },
  },
  {
    id: "management-view",
    source: "Д8",
    text: "Панель руководства (сводка отделов, «Требует внимания», служебный аудит) — CD, DCD и ACD. Действия — на страницах разделов по их правам.",
    allows: (a, r) => r.object === "management" && r.permission === "view" && isLeadership(a),
  },
  {
    id: "events-view",
    source: "А2",
    text: "Событие календаря: открытое — видят все (и гости сайта); всего EMS — сотрудники; отдела — его сотрудники, куратор отдела и руководство.",
    allows: (a, r) => {
      if (r.object !== "events" || r.permission !== "view") return false;
      if (r.eventScope === "open") return true;
      if (r.eventScope === "ems") return a.employee;
      const d = dept(r);
      return (
        r.eventScope === "department" &&
        !!d &&
        (a.departments.has(d) || holds(a, "curator", d) || isLeadership(a))
      );
    },
  },
  {
    id: "events-publish",
    source: "А2",
    text: "Без согласования публикуют и отменяют события: руководство — любые (открытые — только оно); HighStaff и кураторы — своего отдела и всего EMS.",
    allows: (a, r) => {
      if (r.object !== "events" || (r.permission !== "publish" && r.permission !== "delete")) return false;
      if (isLeadership(a)) return true;
      const d = dept(r);
      if (r.eventScope === "department") return !!d && (isHighStaffOf(a, d) || holds(a, "curator", d));
      if (r.eventScope === "ems")
        return a.highStaff || [...a.positions.values()].some((s) => s.has("curator"));
      return false;
    },
  },
  {
    id: "events-propose",
    source: "А2",
    text: "Сотрудник предлагает событие своего отдела или всего EMS — его согласует HighStaff отдела или руководство.",
    allows: (a, r) => {
      if (r.object !== "events" || r.permission !== "create" || !a.employee) return false;
      const d = dept(r);
      return r.eventScope === "ems" || (r.eventScope === "department" && !!d && a.departments.has(d));
    },
  },
  {
    id: "events-decide",
    source: "А2",
    text: "Предложенное событие согласуют HighStaff отдела (для события всего EMS — отдела автора) и руководство.",
    allows: (a, r) => {
      if (r.object !== "events" || (r.permission !== "approve" && r.permission !== "reject")) return false;
      const d = dept(r);
      return isLeadership(a) || (!!d && isHighStaffOf(a, d));
    },
  },
  {
    id: "checks-view",
    source: "Г4",
    text: "График проверок PSID видят сотрудники PSID и руководство.",
    allows: (a, r) =>
      r.object === "checks" &&
      r.permission === "view" &&
      (a.departments.has("PSID") || holds(a, "curator", "PSID") || a.acd),
  },
  {
    id: "checks-configure",
    source: "Г4",
    text: "График проверок PSID и его настройки правит куратор PSID.",
    allows: (a, r) => r.object === "checks" && r.permission === "configure" && holds(a, "curator", "PSID"),
  },
  {
    id: "checks-result",
    source: "Г4",
    text: "Результат проверки отмечают ответственный, HighStaff и куратор PSID, ACD.",
    allows: (a, r) =>
      r.object === "checks" &&
      r.permission === "create" &&
      ((!!r.organizerId && r.organizerId === a.discordId) ||
        isHighStaffOf(a, "PSID") ||
        holds(a, "curator", "PSID") ||
        a.acd),
  },
  {
    id: "exams-view",
    source: "Г3",
    text: "Карточку экзамена или лекции (результат по постоянной ссылке) открывает любой сотрудник EMS.",
    allows: (a, r) => r.object === "exams" && r.permission === "view" && a.employee,
  },
  {
    id: "exams-conduct",
    source: "Г1, Г3, Г4",
    text: "Экзамены отдела принимают инструкторы и HighStaff отдела и ACD; экзамены и лекции IN — DI, инструкторы и HighStaff DI и ACD. Своё — нельзя. Снять экзамен с другого экзаменатора — HighStaff отдела-владельца и ACD.",
    allows: (a, r) => {
      if (r.object !== "exams" || !["view_all", "review", "assign", "revoke"].includes(r.permission))
        return false;
      const d = dept(r);
      if (!d) return a.acd;
      const owner: EmsDepartment = d === "IN" ? "DI" : d;
      // Снять экзамен с другого экзаменатора — старший: HighStaff отдела-владельца и ACD.
      if (r.permission === "revoke") return a.acd || isHighStaffOf(a, owner);
      return (
        a.acd ||
        isInstructorOf(a, owner) ||
        isHighStaffOf(a, owner) ||
        (d === "IN" && a.departments.has("DI"))
      );
    },
  },
  {
    id: "exams-configure",
    source: "Г3",
    text: "Список экзаменов и предел попыток правит куратор отдела; экзамены IN — куратор DI.",
    allows: (a, r) => {
      const d = dept(r);
      if (r.object !== "exams" || r.permission !== "configure" || !d) return false;
      return holds(a, "curator", d === "IN" ? "DI" : d);
    },
  },
  {
    id: "work-view",
    source: "Г5в, Д6",
    text: "Контроль работы открыт HAD, HighStaff, инструкторам и руководству; все отчёты видят весь HAD и руководство, остальные — где они организатор или инициатор.",
    allows: (a, r) => {
      if (r.object !== "work") return false;
      if (r.permission === "view_all") return inHad(a) || a.acd;
      if (r.permission !== "view") return false;
      if (inHad(a) || a.acd) return true;
      // Проводящий брифинг (№119) — из любого отдела — видит отчёты своего брифинга.
      if (r.organizerId != null && r.organizerId === a.discordId && a.employee) return true;
      return (a.highStaff || isInstructor(a)) && r.organizerId == null;
    },
  },
  {
    id: "work-request",
    source: "Г5в, Д6",
    text: "Запросить проделанную работу у любого сотрудника может только HAD (и CD/DCD).",
    allows: (a, r) => r.object === "work" && r.permission === "create" && r.subjectId != null && inHad(a),
  },
  {
    id: "work-review",
    source: "Г5в, Д6, §7.4",
    text: "Отчёты после брифинга и о проделанной работе принимают HighStaff HAD и руководство — все (ACD — не раньше 30 минут); HAD, HighStaff и инструкторы — только те, где они организатор или инициатор.",
    allows: (a, r) => {
      if (r.object !== "work" || !["review", "approve", "reject"].includes(r.permission)) return false;
      if (isHighStaffOf(a, "HAD") || a.acd) return true;
      // Отчёты своего брифинга или запроса принимает тот, кто его проводил (№119: и DI, и старший состав отдела).
      return !!r.organizerId && r.organizerId === a.discordId && a.employee;
    },
  },
  {
    id: "docs-publish",
    source: "§7.4",
    text: "Документы публикуют: отдел PSID, инструкторы, HighStaff и руководство. Удаляют — только CD/DCD.",
    allows: (a, r) =>
      r.object === "docs" &&
      (r.permission === "create" || r.permission === "publish") &&
      (a.departments.has("PSID") || a.highStaff || a.acd || isInstructor(a)),
  },
  {
    id: "doc-templates",
    source: "№92",
    text: "Шаблоны документов правят HighStaff и руководство.",
    allows: (a, r) => r.object === "docs" && r.permission === "configure" && (a.highStaff || a.acd),
  },
  {
    id: "doc-templates-fill",
    source: "№92",
    text: "Шаблоны документов заполняет и сохраняет картинкой только руководство.",
    allows: (a, r) => r.object === "docs" && r.permission === "export" && a.acd,
  },
  {
    id: "docs-view",
    source: "§7.4",
    text: "Документы EMS читает любой сотрудник.",
    allows: (_a, r) => r.object === "docs" && r.permission === "view",
  },
  {
    id: "department-config",
    source: "§7.4",
    text: "Нормативы и формы отдела меняет куратор этого отдела. Устав — только CD/DCD.",
    allows: (a, r) => {
      const d = dept(r);
      return (
        (r.object === "forms" || r.object === "reports") &&
        r.permission === "configure" &&
        !!d &&
        holds(a, "curator", d)
      );
    },
  },
  {
    id: "senior-norms",
    source: "решено 2026-12-08 (№78)",
    text: "Нормативы старшего состава и общие сроки повышения ставит руководство: ACD, DCD, CD.",
    allows: (a, r) => r.object === "reports" && r.permission === "configure" && !dept(r) && isLeadership(a),
  },
  {
    id: "department-forms",
    source: "решено 2026-12-08",
    text: "Формы отдела правят и его Head и Dep Head.",
    allows: (a, r) => {
      const d = dept(r);
      return (
        r.object === "forms" &&
        r.permission === "configure" &&
        !!d &&
        (holds(a, "head", d) || holds(a, "dep_head", d))
      );
    },
  },
  {
    id: "override-senior",
    source: "§8.2",
    text: "Чужое решение меняет старший: CD/DCD — любое; куратор отдела — решения всех в отделе, кроме CD/DCD; HighStaff отдела — решения тех, кто не HighStaff.",
    allows: (a, r) => {
      if (r.permission !== "override_decision" || !r.reviewer) return false;
      const d = dept(r);
      if (!d || isChief(r.reviewer)) return false;
      if (holds(a, "curator", d)) return true;
      return isHighStaffOf(a, d) && !r.reviewer.highStaff && !holds(r.reviewer, "curator", d);
    },
  },
  {
    id: "licenses",
    source: "Б5",
    text: "Лицензии парамедика выдают и продлевают старший состав (HighStaff, кураторы, Head, Dep Head, инструкторы) и руководство; отзывает только руководство.",
    allows: (a, r) => {
      if (r.object !== "licenses") return false;
      if (r.permission === "revoke") return isLeadership(a);
      if (r.permission === "assign") return a.highStaff || a.positions.size > 0 || isLeadership(a);
      return false;
    },
  },
  {
    id: "kb",
    source: "В5, Г6",
    text: "Статьи общей базы знаний пишут и правят только CD/DCD; базы отдела — куратор этого отдела и ACD; разделов «Инструкторы» и HighStaff — ACD.",
    allows: (a, r) => {
      if (r.object !== "kb" || r.permission !== "publish") return false;
      const d = dept(r);
      return d ? a.acd || holds(a, "curator", d) : !!r.kbStaff && a.acd;
    },
  },
  {
    id: "kb-categories",
    source: "№70",
    text: "Категории базы знаний отдела ведут HighStaff, куратор, Head и Dep Head отдела; ACD — всех разделов.",
    allows: (a, r) => {
      if (r.object !== "kb" || r.permission !== "configure") return false;
      if (a.acd) return true;
      const d = dept(r);
      return (
        !!d &&
        (isHighStaffOf(a, d) || holds(a, "curator", d) || holds(a, "head", d) || holds(a, "dep_head", d))
      );
    },
  },
  {
    id: "kb-view",
    source: "В5, Г6",
    text: "Базу знаний читают: общую — все сотрудники; отдела — его сотрудники и должности, IN — ещё HighStaff DI; раздел «Инструкторы» — инструкторы, HighStaff и должности отделов; раздел HighStaff — они же без инструкторов. Руководство — всё.",
    allows: (a, r) => {
      if (r.object !== "kb" || r.permission !== "view") return false;
      if (a.acd) return true;
      const d = dept(r);
      if (d) return a.departments.has(d) || a.positions.has(d) || (d === "IN" && isHighStaffOf(a, "DI"));
      if (!r.kbStaff) return a.employee;
      if (a.highStaff) return true;
      const held = [...a.positions.values()].flatMap((s) => [...s]);
      return held.some((p) => r.kbStaff === "inst" || p !== "instructor");
    },
  },
  {
    id: "ranks",
    source: "§9.2",
    text: "Ранг выдают и меняют (после кадрового аудита): ACD — всем, HighStaff — сотрудникам своего отдела.",
    allows: (a, r) => {
      if (r.object !== "ranks" || r.permission !== "assign") return false;
      const d = dept(r);
      return a.acd || (!!d && isHighStaffOf(a, d));
    },
  },
  {
    id: "staff-member",
    source: "№91, №95, №111",
    text: "Карточки сотрудников: старший состав видит свой отдел (DI — ещё IN), ACD — всех; весь HAD — всех сотрудников, но из истории только взыскания. Отдел, должность и ранг прямо в карточке меняет руководство, ACD — только тем, кто ниже.",
    allows: (a, r) => {
      const s = r.subject;
      if (r.object !== "staff" || !r.staffMember || !s) return false;
      if (r.permission === "assign") return a.acd && staffLevel(s) < staffLevel(a);
      // view_all — вся карточка, view — хотя бы с историей взысканий.
      if (r.permission !== "view" && r.permission !== "view_all") return false;
      if (r.permission === "view" && s.employee && (inHad(a) || seniorHad(a))) return true;
      return a.acd || [...s.departments].some((d) => isSeniorOf(a, d) || (d === "IN" && isSeniorOf(a, "DI")));
    },
  },
  {
    id: "staff-acd",
    source: "§7.3",
    text: "ACD назначает и снимает Head, Dep Head и инструкторов (кроме Head и Dep Head HAD).",
    allows: (a, r) =>
      r.object === "staff" &&
      a.acd &&
      (r.permission === "assign" || r.permission === "revoke") &&
      (r.position === "head" || r.position === "dep_head" || r.position === "instructor"),
  },
  {
    id: "staff-department",
    source: "§7.3",
    text: "В своём отделе: куратор назначает и снимает Head, Dep Head и инструкторов; Head — Dep Head и инструкторов; Dep Head только назначает инструкторов.",
    allows: (a, r) => {
      const d = dept(r);
      if (r.object !== "staff" || !d || !r.position) return false;
      if (r.permission !== "assign" && r.permission !== "revoke") return false;
      if (holds(a, "curator", d)) return ["head", "dep_head", "instructor"].includes(r.position);
      if (holds(a, "head", d)) return ["dep_head", "instructor"].includes(r.position);
      if (holds(a, "dep_head", d)) return r.permission === "assign" && r.position === "instructor";
      return false;
    },
  },
];

// ---------------- Проверка ----------------

function grantMatches(g: EmsGrant, a: EmsActor, r: EmsRightsRequest): boolean {
  if (g.permission !== r.permission || g.object !== r.object) return false;
  if (g.scope === "all") return true;
  const d = dept(r);
  if (g.scope === "department") return d !== null && d === g.department;
  return d === null || a.departments.has(d);
}

/** Можно ли человеку это действие. Причина — для журнала и для текста «нет доступа». */
export function emsCan(
  actor: EmsActor,
  request: EmsRightsRequest,
  grants: readonly EmsGrant[] = [],
): EmsDecision {
  // Техадминистратор — полный доступ, и жёсткие запреты тоже не действуют (№138): режим выключают в профиле.
  if (actor.admin) return { allowed: true, by: "admin", reason: "Технический администратор." };
  for (const rule of EMS_HARD_RULES) {
    const reason = rule.check(actor, request);
    if (reason) return { allowed: false, by: "hard", reason };
  }
  if (actor.offServer) return { allowed: false, by: "default", reason: "Нет на сервере EMS." };

  const matching = grants.filter((g) => grantMatches(g, actor, request));
  const forUser = matching.filter((g) => g.subject === "user" && g.subjectId === actor.discordId);
  const forRoles = matching.filter((g) => g.subject === "role" && actor.roleIds.has(g.subjectId));
  for (const level of [forUser, forRoles]) {
    if (level.some((g) => g.effect === "deny"))
      return { allowed: false, by: "grant", reason: "Запрещено точечным правом." };
    if (level.some((g) => g.effect === "allow"))
      return { allowed: true, by: "grant", reason: "Разрешено точечным правом." };
  }

  if (!actor.employee) return { allowed: false, by: "default", reason: "Нет роли сотрудника EMS." };
  const rule = EMS_DEFAULT_RULES.find((x) => x.allows(actor, request));
  return rule
    ? { allowed: true, by: "default", reason: rule.text }
    : { allowed: false, by: "default", reason: "Нет права по умолчанию и точечного права." };
}

/**
 * Разделы админки, которые видит человек (решено 2026-12-08): формы и нормативы — у кого есть что править,
 * каналы Discord — CD/DCD и куратор PSID (только свой канал), замечания — CD/DCD.
 */
export function emsAdminTools(actor: EmsActor, grants: readonly EmsGrant[] = []): AdminTool[] {
  const can = (object: EmsObject, department: EmsDepartment | null = null) =>
    emsCan(actor, { permission: "configure", object, department }, grants).allowed;
  const anywhere = (object: EmsObject) =>
    can(object) || EMS_DEPARTMENTS.some((department) => can(object, department));
  const chief = actor.admin || (isChief(actor) && actor.employee && !actor.offServer);
  const psid = can("checks", "PSID");
  const open: Record<AdminTool, boolean> = {
    forms: anywhere("forms"),
    norms:
      psid ||
      anywhere("reports") ||
      anywhere("exams") ||
      (["punishments", "absences", "work", "duty"] as const).some((o) => can(o)),
    discord: chief || psid,
    feedback: chief,
  };
  return ADMIN_TOOLS.filter((t) => open[t]);
}
