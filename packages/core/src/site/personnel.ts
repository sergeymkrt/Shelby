/**
 * Кадровые формы и Д5 «Кадровые действия» (этап 10, часть 4; решено 2026-12-05).
 *
 * - Кадровые формы — обычные формы движка с видом (`staff_kind`) и объектом прав `staff`. Вопросы — из
 *   Приложения А; имя, Static, Discord ID и ранг сайт подставляет сам.
 * - Перевод между отделами — одна форма: выбор отдела (PM, DI, PSID, HAD; ветка IN закрыта) и вопросы
 *   выбранной ветки. Рассматривают HighStaff и куратор отдела, куда переводятся, и CD/DCD; исходный отдел
 *   видит. После одобрения в Д5 — команда `/перевод` и ссылка на кадровый аудит.
 * - Одобрение перевода из EMS — CD/DCD; переаттестация — HighStaff HAD; блат — HighStaff отдела
 *   сотрудника и CD/DCD; помощь старшего состава — благодарность без решения (№69): видит только руководство,
 *   помогавшему сразу засчитывается служебное действие.
 * - Назначения и снятия (§7.3) — запись со ссылкой на кадровый аудит; команды `/назначение на должность`
 *   пока нет (синтаксис ждём от владельца кадрового бота). Роли Discord под должность меняет бот EMS
 *   через очередь (`planMemberRoles`, №91); Д5 показывает расхождения.
 * - Вакансии открывает и заявления на них рассматривает старший состав отдела по должности (№89,
 *   `managesVacancy`); заявление — одна форма на все вакансии (№86). Сами по сроку не закрываются.
 */
import {
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  type EmsPosition,
  holds,
  isChief,
  isEmsDepartment,
  isLeadership,
} from "./ems-roles";
import type { FormAnswers, FormQuestion, FormSchema } from "./forms";
import { checkAuditUrl, presetEvidence as evidence, presetLine as line } from "./ranks";

export const STAFF_FORM_KINDS = [
  "transfer",
  "transfer_out",
  "recert",
  "blat",
  "hs_help",
  "position",
] as const;
export type StaffFormKind = (typeof STAFF_FORM_KINDS)[number];
export const isStaffFormKind = (v: unknown): v is StaffFormKind =>
  typeof v === "string" && (STAFF_FORM_KINDS as readonly string[]).includes(v);

export const STAFF_FORM_KIND_TITLE: Record<StaffFormKind, string> = {
  transfer: "Перевод в другой отдел",
  transfer_out: "Одобрение перевода из EMS",
  recert: "Переаттестация",
  blat: "Запрос на блат",
  hs_help: "Помощь старшего состава",
  position: "Заявление на должность",
};

/** Кто открывает вакансии и рассматривает заявления на них (№89): для подсказок и отказов. */
export const VACANCY_MANAGERS =
  "инструктор — Dep Head, Head и куратор отдела; Dep Head — Head и куратор отдела; Head — Head отдела; все они — и руководство; ACD и куратор — только CD/DCD";

/** Кто рассматривает: для подсказок на страницах. */
export const STAFF_FORM_REVIEWERS: Record<StaffFormKind, string> = {
  transfer: "HighStaff и куратор отдела, куда переводятся, и CD/DCD",
  transfer_out: "CD/DCD",
  recert: "HighStaff HAD и CD/DCD",
  blat: "HighStaff отдела сотрудника и CD/DCD",
  hs_help: "руководство (CD, DCD, ACD)",
  position: VACANCY_MANAGERS,
};

/** Куда можно перевестись: ветка IN закрыта до подтверждения (§10.1). */
export const STAFF_TRANSFER_DEPARTMENTS = [
  "PM",
  "DI",
  "PSID",
  "HAD",
] as const satisfies readonly EmsDepartment[];

/** Вопрос выбора отдела в форме перевода: его ответ решает, кто рассматривает. */
export const TRANSFER_DEPARTMENT_QUESTION = "department";

/** Основной отдел человека: первый по порядку отделов (два отдела — ошибка ролей, §7.1). */
export const primaryDepartment = (a: EmsActor): EmsDepartment | null =>
  EMS_DEPARTMENTS.find((d) => a.departments.has(d)) ?? null;

export const STAFF_LIMITS = {
  note: 500,
  vacancyDescription: 2000,
} as const;

/**
 * Отдел, по которому решается заявка: перевод — выбранный отдел; блат — отдел автора; переаттестация и
 * помощь старшего состава — HAD; перевод из EMS — без отдела. Строка — ошибка подачи.
 */
export function staffFormDepartment(
  kind: StaffFormKind,
  answers: FormAnswers,
  author: EmsActor,
): EmsDepartment | null | string {
  switch (kind) {
    case "transfer": {
      const to = answers[TRANSFER_DEPARTMENT_QUESTION];
      if (typeof to !== "string" || !(STAFF_TRANSFER_DEPARTMENTS as readonly string[]).includes(to))
        return "Выберите отдел, в который переводитесь.";
      if (author.departments.has(to as EmsDepartment)) return `Вы уже в отделе ${to}.`;
      return to as EmsDepartment;
    }
    case "blat":
      // Руководство без отдела: решают CD/DCD (2026-12-08).
      return (
        primaryDepartment(author) ??
        (isLeadership(author) ? null : "Блат запрашивает сотрудник отдела: роли отдела у вас нет.")
      );
    case "recert":
    case "hs_help":
      return "HAD";
    case "position": {
      const v = positionOf(answers);
      if (!v) return "Выберите вакансию.";
      // На ACD и куратора решают CD/DCD, а не их будущие подчинённые.
      return LEADING_VACANCIES.includes(v.title) ? null : v.department;
    }
    case "transfer_out":
      return null;
  }
}

/** Помогавший старший состав: выбирается из списка; себя указать нельзя. */
export function checkHelper(raw: unknown, authorId: string, highStaff: ReadonlySet<string>): string | null {
  const id = typeof raw === "string" ? raw : "";
  if (!id) return "Выберите, кто из старшего состава помог.";
  if (id === authorId) return "Себя указать нельзя.";
  if (!highStaff.has(id)) return "Выберите сотрудника старшего состава из списка.";
  return null;
}

/** Команда `/перевод` (§10.1) без скобок шаблона — как `/повышение` (решено 2026-12-04). */
export function transferCommand(input: {
  userId: string;
  fromRoleId: string | null;
  toRoleId: string | null;
  link: string;
}): string {
  const role = (id: string | null) => (id ? `<@&${id}>` : "<ID роли не задан>");
  return `/перевод пользователь: <@${input.userId}> был: ${role(input.fromRoleId)} стал: ${role(input.toRoleId)} причина: ${input.link}`;
}

// ---------------- Исполнение и назначения ----------------

export const STAFF_EVENT_KINDS = ["transfer", "transfer_out", "appoint", "remove"] as const;
export type StaffEventKind = (typeof STAFF_EVENT_KINDS)[number];
export const STAFF_EVENT_TITLE: Record<StaffEventKind, string> = {
  transfer: "Перевод",
  transfer_out: "Перевод из EMS",
  appoint: "Назначение",
  remove: "Снятие",
};

export const EMS_POSITION_TITLE: Record<EmsPosition, string> = {
  curator: "Куратор",
  head: "Head",
  dep_head: "Dep Head",
  instructor: "Инструктор",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

/** Исполнение одобренного перевода: ссылка на кадровый аудит обязательна, заметка — нет. */
export function checkStaffExecution(raw: unknown): { auditLink: string; note: string } | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const auditLink = checkAuditUrl(raw.auditLink);
  if (!auditLink) return "Вставьте ссылку на сообщение в канале кадрового аудита.";
  const note = text(raw.note);
  if (note.length > STAFF_LIMITS.note) return `Заметка не длиннее ${STAFF_LIMITS.note} знаков.`;
  return { auditLink, note };
}

/** Назначение или снятие (§7.3): кто, отдел, должность, кадровый аудит. */
export function checkStaffAppointment(
  raw: unknown,
  staff: ReadonlySet<string>,
):
  | {
      kind: "appoint" | "remove";
      userId: string;
      department: EmsDepartment;
      position: EmsPosition;
      auditLink: string;
      note: string;
    }
  | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const kind = raw.kind === "appoint" || raw.kind === "remove" ? raw.kind : null;
  if (!kind) return "Выберите: назначить или снять.";
  const userId = typeof raw.userId === "string" ? raw.userId : "";
  if (!staff.has(userId)) return "Выберите сотрудника из списка.";
  if (!isEmsDepartment(raw.department)) return "Выберите отдел.";
  const position = raw.position;
  if (typeof position !== "string" || !(position in EMS_POSITION_TITLE)) return "Выберите должность.";
  const exec = checkStaffExecution(raw);
  if (typeof exec === "string") return exec;
  return {
    kind,
    userId,
    department: raw.department,
    position: position as EmsPosition,
    ...exec,
  };
}

/**
 * Расхождение ролей Discord после кадрового действия: что должно быть по записи и чего нет в кэше бота.
 * Пустой список — всё сходится.
 */
export function staffRoleMismatch(
  actor: EmsActor | null,
  e: { kind: StaffEventKind; departmentFrom: string; departmentTo: string; position: string | null },
): string[] {
  if (e.kind === "transfer_out") return actor?.employee ? ["Роль сотрудника EMS ещё есть"] : [];
  if (!actor?.employee) return ["Нет роли сотрудника EMS"];
  const out: string[] = [];
  const to = isEmsDepartment(e.departmentTo) ? e.departmentTo : null;
  const from = isEmsDepartment(e.departmentFrom) ? e.departmentFrom : null;
  if (e.kind === "transfer") {
    if (to && !actor.departments.has(to)) out.push(`Нет роли отдела ${to}`);
    if (from && from !== to && actor.departments.has(from)) out.push(`Осталась роль отдела ${from}`);
  }
  const position = e.position && e.position in EMS_POSITION_TITLE ? (e.position as EmsPosition) : null;
  if (position && to) {
    const has = actor.positions.get(to)?.has(position) ?? false;
    const title = `${EMS_POSITION_TITLE[position]} ${to}`;
    if (e.kind === "appoint" && !has) out.push(`Нет роли «${title}»`);
    if (e.kind === "remove" && has) out.push(`Осталась роль «${title}»`);
  }
  return out;
}

/** Должности вакансий: только из списка (замечание №65). */
export const VACANCY_TITLES = [
  "Assistant Chief Doctor",
  "Curator of Department",
  "Head of Department",
  "Deputy Head of Department",
  "Instructor",
] as const;

const LEADING_VACANCIES: readonly string[] = ["Assistant Chief Doctor", "Curator of Department"];

/** Отделы, где есть должности и вакансии: у IN своих должностей нет, его ведёт DI (№118). */
export const VACANCY_DEPARTMENTS: readonly EmsDepartment[] = EMS_DEPARTMENTS.filter((d) => d !== "IN");

/** Вопрос выбора вакансии в заявлении на должность: его ответ решает, кто рассматривает. */
export const POSITION_QUESTION = "vacancy";
export const positionOption = (v: { department: string; title: string }) => `${v.department} · ${v.title}`;
const POSITIONS = VACANCY_DEPARTMENTS.flatMap((department) =>
  VACANCY_TITLES.map((title) => ({ department, title })),
);

/** Вакансия, на которую подано заявление. */
export function positionOf(answers: FormAnswers) {
  return POSITIONS.find((v) => positionOption(v) === answers[POSITION_QUESTION]) ?? null;
}

/**
 * Открывает ли человек вакансию на эту должность отдела и рассматривает ли заявления на неё (№89): только
 * на должность ниже своей, Head — и на Head; на ACD и куратора — только CD/DCD.
 */
export function managesVacancy(a: EmsActor, department: EmsDepartment, title: string): boolean {
  if (isChief(a)) return (VACANCY_TITLES as readonly string[]).includes(title);
  const any = (...positions: EmsPosition[]) =>
    a.acd || positions.some((position) => holds(a, position, department));
  switch (title) {
    case "Head of Department":
      return any("head");
    case "Deputy Head of Department":
      return any("head", "curator");
    case "Instructor":
      return any("dep_head", "head", "curator");
    default:
      return false;
  }
}

/** Заготовка заявления на должность: выбор вакансии и общие вопросы (№89). */
export const POSITION_FORM = {
  slug: "position",
  title: "Заявление на должность",
  schema: {
    questions: [
      {
        id: POSITION_QUESTION,
        title: "На какую вакансию?",
        hint: "",
        required: true,
        showIf: null,
        type: "select",
        options: POSITIONS.map(positionOption),
      },
      line("ooc_name", "[OOC] Как вас зовут?", true),
      line("ooc_age", "[OOC] Сколько вам лет?", true),
      line("ooc_timezone", "[OOC] Какой у вас часовой пояс?", true),
      line("ooc_online", "[OOC] Какой у вас средний онлайн (кол-во часов)?", true),
      line(
        "ooc_playtime",
        "[OOC] Когда вы чаще всего в игре (ночь/утро/день/вечер, можно промежуток указать)?",
        true,
      ),
      multi("ooc_why_you", "[OOC] Почему именно вы должны занять данную должность?", true),
      multi("ooc_why", "[OOC] Почему вы хотите занять данную должность?", true),
      multi(
        "ooc_experience",
        "[OOC] Был ли у вас ранее опыт на должности старшего состава? Если да, расскажите подробно в каком отделе/фракции/должности.",
        true,
      ),
      {
        id: "ooc_charter",
        title: "[OOC] Как вы оцениваете свои знания устава? (от 1 до 10)",
        hint: "",
        required: true,
        showIf: null,
        type: "number",
        min: 1,
        max: 10,
        integer: true,
      },
      line("ic_name", "[IC] Имя и Фамилия?", true),
      line("ic_age", "[IC] Сколько вам лет?", true),
      multi(
        "ic_punishments",
        "[IC] Получали ли вы когда-нибудь выговоры? Если да, то расскажите подробно за что:",
        true,
      ),
      line("ic_rank", "[IC] Ваш ранг:", true),
    ],
  } satisfies FormSchema as FormSchema,
};

/** Без выбора вакансии заявление некому рассматривать — такую форму не публикуем. */
export function positionSchemaError(schema: FormSchema): string | null {
  const q = schema.questions.find((x) => x.id === POSITION_QUESTION);
  const ok =
    q?.type === "select" &&
    q.required &&
    !q.showIf &&
    POSITIONS.every((v) => q.options.includes(positionOption(v)));
  return ok
    ? null
    : "Верните обязательный вопрос «На какую вакансию?» со всеми вариантами: по нему выбирается, кто рассматривает.";
}

/** Вопросы для заполнения: в выборе — только открытые вакансии. */
export const withOpenVacancies = (schema: FormSchema, open: readonly string[]): FormSchema => ({
  questions: schema.questions.map((q) =>
    q.id === POSITION_QUESTION && q.type === "select"
      ? { ...q, options: q.options.filter((o) => open.includes(o)) }
      : q,
  ),
});

/** Вакансия: отдел, должность из списка, описание. */
export function checkVacancy(
  raw: unknown,
): { department: EmsDepartment; title: string; description: string } | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (!isEmsDepartment(raw.department)) return "Выберите отдел.";
  if (!VACANCY_DEPARTMENTS.includes(raw.department)) return "В этом отделе нет должностей.";
  const title = text(raw.title);
  if (!(VACANCY_TITLES as readonly string[]).includes(title)) return "Выберите должность из списка.";
  const description = text(raw.description);
  if (description.length > STAFF_LIMITS.vacancyDescription)
    return `Описание не длиннее ${STAFF_LIMITS.vacancyDescription} знаков.`;
  return { department: raw.department, title, description };
}

// ---------------- Стандартные кадровые формы ----------------

export interface StaffFormPreset {
  slug: string;
  title: string;
  description: string;
  kind: StaffFormKind;
  schema: FormSchema;
}

function multi(
  id: string,
  title: string,
  required: boolean,
  showIf: FormQuestion["showIf"] = null,
): FormQuestion {
  return { id, title, hint: "", required, showIf, type: "text", multiline: true, maxLength: 2000 };
}

const branch = (d: (typeof STAFF_TRANSFER_DEPARTMENTS)[number]) => ({
  questionId: TRANSFER_DEPARTMENT_QUESTION,
  anyOf: [d],
});

/**
 * Вопросы — из Приложения А («Заявление на перевод в отдел …», «Одобрение на перевод из EMS», «Запись на
 * переаттестацию», «Запрос на блат», «Отчёт о помощи СС»). Убраны имя, Static, Discord ID и текущий ранг —
 * их подставляет сайт; помогавшего старшего состава выбирают из списка на странице формы. «Текст +
 * вложения» — текст и отдельный вопрос с фото и ссылками, как «Прочее» в отчётах.
 */
export const STAFF_FORM_PRESETS: readonly StaffFormPreset[] = [
  {
    slug: "transfer",
    title: "Заявление на перевод в другой отдел",
    description:
      "Выберите отдел — откроются его вопросы. Рассматривают HighStaff и куратор этого отдела. Текущий отдел и ранг сайт подставит сам.",
    kind: "transfer",
    schema: {
      questions: [
        {
          id: TRANSFER_DEPARTMENT_QUESTION,
          title: "В какой отдел хотите перевестись?",
          hint: "",
          required: true,
          showIf: null,
          type: "select",
          options: [...STAFF_TRANSFER_DEPARTMENTS],
        },
        multi("pm_experience", "Укажите ваш опыт в PM", true, branch("PM")),
        multi("pm_why", "Почему решили выбрать наш отдел?", true, branch("PM")),
        multi("di_experience", "Ваш опыт в DI/подобных отделах", true, branch("DI")),
        multi("di_why", "Почему Вы решили выбрать наш отдел?", true, branch("DI")),
        { ...line("di_timezone", "Часовой пояс", true), showIf: branch("DI") },
        multi("psid_experience", "Укажите ваш опыт", true, branch("PSID")),
        multi("psid_why", "Почему решили выбрать наш отдел?", true, branch("PSID")),
        multi("had_experience", "Ваш опыт в HAD", true, branch("HAD")),
        multi("had_why", "Почему решили выбрать именно HAD?", true, branch("HAD")),
      ],
    },
  },
  {
    slug: "transfer-out",
    title: "Одобрение перевода из EMS",
    description: "Рассматривают CD и DCD. Ранг сайт подставит сам.",
    kind: "transfer_out",
    schema: {
      questions: [
        evidence("tablet", "Фото планшета", false),
        {
          id: "faction",
          title: "В какую фракцию хотите перевестись?",
          hint: "",
          required: false,
          showIf: null,
          // Одна фракция (№72).
          type: "select",
          options: ["LSPD", "LSCSD", "WN", "GOV", "FIB", "SANG"],
        },
      ],
    },
  },
  {
    slug: "recert",
    title: "Запись на переаттестацию",
    description: "Рассматривает HighStaff HAD. Правила переаттестации — в «Моей дисциплине».",
    kind: "recert",
    schema: {
      questions: [
        multi("reason", "Причина выдачи переаттестации (указать ссылку если есть)", true),
        line("time", "Удобное время прохождения", true),
      ],
    },
  },
  {
    slug: "blat",
    title: "Запрос на блат",
    description: "Рассматривают HighStaff вашего отдела и CD/DCD. Текущий ранг сайт подставит сам.",
    kind: "blat",
    schema: {
      questions: [
        line("rank_wanted", "Желаемый ранг", true),
        multi("reason", "Причина", true),
        evidence("reason_evidence", "Причина — доказательства", false),
      ],
    },
  },
  {
    slug: "hs-help",
    title: "Отчёт о помощи старшего состава",
    description:
      "Подаёт тот, кому помогли. Выберите, кто из старшего состава помог: руководство увидит вашу благодарность.",
    kind: "hs_help",
    schema: { questions: [multi("work", "Описание работы", true)] },
  },
];
