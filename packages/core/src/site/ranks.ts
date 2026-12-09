/**
 * Ранги EMS и отчёты на повышение (§7.1, §9; решено 2026-12-04).
 *
 * - Ранг хранится на сайте. Ранги 1–9 — обычные повышения отдела, 10–16 — старший состав.
 * - 9 → 10 — назначение, не отчёт: отдел повышает до 9. IN — с 1 по 3 ранг; на 3 ранге человек
 *   переводится в PM отдельным переводом, отдел сам не меняется.
 * - Инструкторы, должности отдела, HighStaff, руководство и ранги 10+ подают отчёт High Staff.
 * - Ранг меняют вручную после кадрового аудита (ссылка обязательна); одобрение отчёта ранг не меняет.
 */
import type { FormQuestion, FormSchema } from "./forms";
import {
  type EmsActor,
  type EmsDepartment,
  type EmsPosition,
  holds,
  isChief,
  isEmsDepartment,
  isIntern,
  isHighStaffOf,
  isLeadership,
} from "./ems-roles";

/** reportMax — до какого ранга повышаются отчётом: 13 — куратор, выше — назначение (№91). */
export const EMS_RANK = { min: 1, max: 16, ordinaryMax: 9, internMax: 3, reportMax: 13 } as const;

/** Ранги старшего состава — должности отдела, и сколько на отдел мест (№91). */
export const RANK_SEATS: Readonly<Record<number, { position: EmsPosition; title: string; seats: number }>> = {
  11: { position: "dep_head", title: "Dep Head", seats: 3 },
  12: { position: "head", title: "Head", seats: 1 },
  13: { position: "curator", title: "Куратор", seats: 1 },
};

/**
 * Почему отчёт на этот ранг не подать: места на его должность заняты другими во всех отделах человека
 * (№91); null — место есть. Кто занимает — по ролям Discord.
 */
export function takenSeat(actor: EmsActor, to: number, staff: readonly EmsActor[]): string | null {
  const seat = RANK_SEATS[to];
  const departments = [...actor.departments];
  if (!seat || !departments.length) return null;
  const free = departments.some(
    (d) =>
      staff.filter((x) => x.employee && x.discordId !== actor.discordId && holds(x, seat.position, d))
        .length < seat.seats,
  );
  return free
    ? null
    : `${to} ранг — ${seat.title} ${departments.join(", ")}: ${seat.seats === 1 ? "должность занята" : `все места (${seat.seats}) заняты`}.`;
}

/**
 * Потолок ранга по должности (№121): с должностью повышаются только до её ранга, выше — с новой
 * должностью. Несколько должностей — по старшей. Без должности — null.
 */
export const POSITION_RANK_CAP: Readonly<Record<EmsPosition, number>> = {
  instructor: 10,
  dep_head: 11,
  head: 12,
  curator: 13,
};
export const LEADERSHIP_RANK_CAP = { acd: 14, dcd: 15, cd: 16 } as const;
const POSITION_TITLE: Readonly<Record<EmsPosition, string>> = {
  instructor: "инструктора",
  dep_head: "Dep Head",
  head: "Head",
  curator: "куратора",
};

export function positionRankCap(actor: EmsActor): { cap: number; title: string } | null {
  if (actor.cd) return { cap: LEADERSHIP_RANK_CAP.cd, title: "CD" };
  if (actor.dcd) return { cap: LEADERSHIP_RANK_CAP.dcd, title: "DCD" };
  if (actor.acd) return { cap: LEADERSHIP_RANK_CAP.acd, title: "ACD" };
  let best: { cap: number; title: string } | null = null;
  for (const set of actor.positions.values())
    for (const p of set)
      if (!best || POSITION_RANK_CAP[p] > best.cap)
        best = { cap: POSITION_RANK_CAP[p], title: POSITION_TITLE[p] };
  return best;
}

/** Сколько любых служебных действий с прошлого повышения нужно человеку с должностью (№121). */
export const POSITION_PROMOTION_ACTIONS = 5;

/** Только инструктор (без другой должности, не HighStaff и не руководство): число действий задаёт отдел. */
export function isOnlyInstructor(actor: EmsActor): boolean {
  const positions = [...actor.positions.values()].flatMap((s) => [...s]);
  return (
    !actor.highStaff &&
    !isLeadership(actor) &&
    positions.length > 0 &&
    positions.every((x) => x === "instructor")
  );
}

/**
 * Сколько действий нужно для отчёта на повышение (№121): у должности — 5, у инструктора — сколько задал
 * его отдел (пусто — тоже 5). Без должности — null: правило не действует.
 */
export function promotionActionsNeeded(actor: EmsActor, instructorActions: number | null): number | null {
  if (!positionRankCap(actor)) return null;
  if (isOnlyInstructor(actor)) return instructorActions ?? POSITION_PROMOTION_ACTIONS;
  return POSITION_PROMOTION_ACTIONS;
}

export const isEmsRank = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= EMS_RANK.min && v <= EMS_RANK.max;

/** Чей отчёт на повышение: отдела или общий High Staff. */
export type PromotionTrack = { kind: "department"; department: EmsDepartment } | { kind: "high_staff" };

export interface PromotionOption {
  track: PromotionTrack;
  from: number;
  /** Целевой ранг; null — повышаться этим отчётом дальше некуда (причина в `blocked`). */
  to: number | null;
  blocked: string | null;
}

/** Старший состав по должности на сайте: им — отчёт High Staff, даже если ранг ещё ниже 10. */
export const usesHighStaffPromotion = (actor: EmsActor, rank: number): boolean =>
  rank > EMS_RANK.ordinaryMax || actor.highStaff || actor.positions.size > 0 || isLeadership(actor);

/**
 * Какой отчёт на повышение человек видит. Пусто — ранг не выдан или нет отдела.
 * Несколько отделов — по варианту на каждый (выбирает сам).
 */
export function promotionOptions(
  actor: EmsActor,
  rank: number | null,
  /** Сотрудники EMS: по ним видно, есть ли место на должность следующего ранга. Без них места не проверяем. */
  staff: readonly EmsActor[] = [],
): PromotionOption[] {
  if (rank === null || !isEmsRank(rank)) return [];
  if (isChief(actor))
    return [
      { track: { kind: "high_staff" }, from: rank, to: null, blocked: "CD и DCD — высшие должности EMS." },
    ];
  if (usesHighStaffPromotion(actor, rank)) {
    const cap = positionRankCap(actor);
    if (cap && rank >= cap.cap)
      return [
        {
          track: { kind: "high_staff" },
          from: rank,
          to: null,
          blocked: `С должностью ${cap.title} повышаются до ${cap.cap} ранга, выше — с новой должностью.`,
        },
      ];
    const taken = takenSeat(actor, rank + 1, staff);
    if (taken) return [{ track: { kind: "high_staff" }, from: rank, to: null, blocked: taken }];
    return [
      {
        track: { kind: "high_staff" },
        from: rank,
        to: rank < EMS_RANK.reportMax ? rank + 1 : null,
        blocked:
          rank < EMS_RANK.reportMax
            ? null
            : `Отчётом повышаются до ${EMS_RANK.reportMax} ранга (куратор), выше — назначение.`,
      },
    ];
  }
  return [...actor.departments].map((department) => {
    const top = department === "IN" ? EMS_RANK.internMax : EMS_RANK.ordinaryMax;
    if (rank < top)
      return { track: { kind: "department", department }, from: rank, to: rank + 1, blocked: null };
    return {
      track: { kind: "department", department },
      from: rank,
      to: null,
      blocked:
        department === "IN"
          ? `IN повышается до ${EMS_RANK.internMax} ранга, дальше — перевод в PM, заявление не нужно.`
          : `${EMS_RANK.ordinaryMax + 1} ранг — назначение старшим составом, не отчёт на повышение.`,
    };
  });
}

/**
 * Кто подаёт отчёт на повышение и вне своего трека (решено 2026-12-08): руководство — любой, HighStaff —
 * отчёт своего отдела (DI — и IN, который ведёт) и High Staff. Целевого ранга у такого отчёта нет.
 */
export function canFillPromotion(actor: EmsActor, department: string): boolean {
  if (isLeadership(actor)) return true;
  if (!department) return actor.highStaff;
  if (!isEmsDepartment(department)) return false;
  return isHighStaffOf(actor, department) || (department === "IN" && isHighStaffOf(actor, "DI"));
}

/**
 * Чьи формы сотрудников человек видит и подаёт (решено 2026-12-08): общие и своего отдела; HighStaff DI —
 * и IN; отчёты High Staff — старший состав; руководство и техадминистратор — все. Заявление на
 * квалификацию «Терапевт» — всем, кроме интернов, отчёт терапевта — ещё и терапевтам. Заявление на
 * перевод интерн не подаёт: на 3 ранге его переводят в PM (№71).
 */
export function canSeeForm(
  actor: EmsActor,
  form: {
    slug: string;
    department: string;
    rightsObject: string;
    reportKind: string | null;
    staffKind: string | null;
  },
  rank: number | null,
): boolean {
  if (actor.admin || isLeadership(actor)) return true;
  const { department } = form;
  if (isIntern(actor)) {
    if (form.slug === "therapist-application") return false;
    if (form.staffKind === "transfer") return false;
  }
  if (!department) {
    if (form.rightsObject !== "reports") return true;
    return actor.highStaff || (form.reportKind === "promotion" && usesHighStaffPromotion(actor, rank ?? 0));
  }
  if (form.slug === "therapist-application") return true;
  if (form.slug === "therapist-report" && actor.therapist) return true;
  if (!isEmsDepartment(department)) return false;
  return (
    actor.departments.has(department) ||
    actor.positions.has(department) ||
    (department === "IN" && isHighStaffOf(actor, "DI"))
  );
}

/** Отдел формы для трека: у отчёта High Staff отдела нет (пустая строка, как у общих форм). */
export const trackDepartment = (t: PromotionTrack): string => (t.kind === "department" ? t.department : "");

export const trackTitle = (t: PromotionTrack): string =>
  t.kind === "department" ? `Отчёт на повышение ${t.department}` : "Отчёт на повышение High Staff";

/** Ссылка на кадровый аудит: обязательна при смене уже выданного ранга. */
export function checkAuditUrl(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > 500) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

// ---------------- Стандартные формы повышения ----------------

/**
 * Вопросы — из Приложения А ТЗ (формы CASTA и Google). Убраны: имя, Static, Discord ID (берутся из
 * профиля и ника) и «С какого на какой ранг» (текущий и целевой ранг подставляет сайт). Каждый пункт
 * с «текстом + вложениями и ссылками» — фото со ссылками: количество проверяющий считает по
 * доказательствам (§9.1). Обязательность — как в источнике. Дальше формы правят в конструкторе.
 */
export interface PromotionFormPreset {
  slug: string;
  title: string;
  description: string;
  track: PromotionTrack;
  schema: FormSchema;
}

const evidence = (id: string, title: string, required: boolean, hint = ""): FormQuestion => ({
  id,
  title,
  hint,
  required,
  showIf: null,
  type: "photo",
  maxFiles: 50,
  links: true,
  weight: null,
});

const line = (id: string, title: string, required: boolean): FormQuestion => ({
  id,
  title,
  hint: "",
  required,
  showIf: null,
  type: "text",
  multiline: false,
  maxLength: 200,
});

const DESCRIPTION =
  "Текущий и целевой ранг сайт подставит сам. Прикрепите доказательства к каждому пункту — фото или ссылки.";

export const PROMOTION_FORM_PRESETS: readonly PromotionFormPreset[] = [
  {
    slug: "pm-promotion",
    title: "Отчёт на повышение | PM",
    description: DESCRIPTION,
    track: { kind: "department", department: "PM" },
    schema: {
      questions: [
        evidence("pills_elsh", "Выданные таблетки | ELSH", false),
        evidence("pills_sandy_paleto", "Выданные таблетки | Sandy Shores / Paleto Bay", false),
        evidence("vaccines_elsh", "Сделанные вакцины | ELSH", false),
        evidence("vaccines_sandy_paleto", "Сделанные вакцины | Sandy Shores / Paleto Bay", false),
        evidence("fa_day", "Оказание ПМП | День", false),
        evidence("fa_night", "Оказание ПМП | Ночь", false),
        evidence("fa_golden_day", "Оказание ПМП Золотой час | День", false),
        evidence("fa_golden_night", "Оказание ПМП Золотой час | Ночь", false),
        evidence("tablet_profile", "Фото профиля с планшета", false),
      ],
    },
  },
  {
    slug: "in-promotion",
    title: "Отчёт на повышение | IN",
    description: DESCRIPTION,
    track: { kind: "department", department: "IN" },
    schema: {
      questions: [
        evidence("pills_elsh", "Таблетки | ELSH", false),
        evidence("pills_sandy_paleto", "Таблетки | Sandy Shores / Paleto Bay", false),
        {
          id: "exam",
          title: "Экзамен",
          hint: "Ссылка на сданный устный экзамен.",
          required: false,
          showIf: null,
          type: "url",
        },
        evidence("duty", "Дежурства", false),
        evidence("fa_day", "ПМП | День", false),
        evidence("fa_night", "ПМП | Ночь", false),
        evidence("vaccines_elsh", "Вакцины | ELSH", false),
        evidence("vaccines_sandy_paleto", "Вакцины | Sandy Shores / Paleto Bay", false),
      ],
    },
  },
  {
    slug: "di-promotion",
    title: "Отчёт на повышение | DI",
    description: DESCRIPTION,
    track: { kind: "department", department: "DI" },
    schema: {
      questions: [
        evidence("interviews_day", "Собеседования | День", true),
        evidence("interviews_night", "Собеседования | Ночь", true),
        evidence("oral_exams_day", "Устные экзамены интернам | День", true),
        evidence("oral_exams_night", "Устные экзамены интернам | Ночь", true),
        evidence("gov_wave", "Гос. волны", true),
        evidence("intern_reports", "Проверка отчётов интернов", true),
        evidence("pills_elsh", "Таблетки | ELSH", true),
        evidence("pills_sandy_paleto", "Таблетки | Sandy Shores / Paleto Bay", true),
        evidence("vaccines_elsh", "Вакцинация | ELSH", true),
        evidence("vaccines_sandy_paleto", "Вакцинация | Sandy Shores / Paleto Bay", true),
        evidence("fa_day", "ПМП | День", true),
        evidence("fa_night", "ПМП | Ночь", true),
        line("bonus_points", "Дополнительные баллы (бонусы)", true),
        line("total_points", "Общее количество баллов", true),
      ],
    },
  },
  {
    slug: "psid-promotion",
    title: "Отчёт на повышение | PSID",
    description: DESCRIPTION,
    track: { kind: "department", department: "PSID" },
    schema: {
      questions: [
        evidence("certificates_elsh", "Мед. справки | ELSH", true),
        evidence("certificates_sandy_paleto", "Мед. справки | Sandy Shores / Paleto Bay", true),
        evidence("duty", "Дежурства", true),
        evidence("checks", "Проверки", true),
        evidence("pills_elsh", "Таблетки | ELSH", true),
        evidence("pills_sandy_paleto", "Таблетки | Sandy Shores / Paleto Bay", true),
        evidence("vaccines_elsh", "Вакцины | ELSH", true),
        evidence("vaccines_sandy_paleto", "Вакцины | Sandy Shores / Paleto Bay", true),
        evidence("fa_day", "ПМП | День", true),
        evidence("fa_night", "ПМП | Ночь", true),
        evidence("gov_wave", "Гос. волна", true),
        evidence("mental_help", "Психическая помощь", true),
        evidence("medical_exam", "Мед. освидетельствование", true),
      ],
    },
  },
  {
    slug: "had-promotion",
    title: "Отчёт на повышение | HAD",
    description: DESCRIPTION,
    track: { kind: "department", department: "HAD" },
    schema: {
      questions: [
        evidence("absences_reviewed", "Отсмотренные перерывы / отпуска", false),
        evidence("reprimands", "Выданные выговоры", false),
        evidence("radio_checks", "Проверка рации / прогулов", false),
        evidence("duty", "Дежурства ELSH / SH / PB", false),
        evidence("briefing_help", "Помощь в проведении брифинга", false),
        {
          id: "other",
          title: "Прочее",
          hint: "",
          required: false,
          showIf: null,
          type: "text",
          multiline: true,
          maxLength: 2000,
        },
        evidence("other_evidence", "Прочее — доказательства", false),
      ],
    },
  },
  {
    slug: "high-staff-promotion",
    title: "Отчёт на повышение | High Staff",
    description: DESCRIPTION,
    track: { kind: "high_staff" },
    schema: {
      questions: [evidence("work_evidence", "Доказательства проделанной работы", true)],
    },
  },
];

/** Помощники пресетов — и для недельников (`reports.ts`). */
export { evidence as presetEvidence, line as presetLine };
