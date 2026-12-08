/**
 * Отсутствия (Г5б, В8, §10.3; решено 2026-12-04, этап 9).
 *
 * - Перерыв (обед) — начало и длительность (готовый вариант; 1,5 и 2 часа есть всегда, №103). Меньше часа — скриншот планшета,
 *   действует сразу, HAD может отклонить; от часа до двух — доказательства работы и одобрение HAD; дольше двух
 *   часов нельзя (решено 2026-12-08). IC- и OOC-отпуск (OOC включает прежнюю «OOC-командировку») — причина,
 *   начало, конец; через рассмотрение: обычный — средний или старший HAD, CD/DCD.
 * - Отпуск согласуют по должности автора (№96, `absenceRoute`): этапы по порядку, отказ на любом — отказ заявки.
 * - Пересечения своих отсутствий (на рассмотрении и одобренных) запрещены. Лимиты — настройка, по
 *   умолчанию пустая. «Завершено» — само по времени: одобренное после окончания уходит в архив.
 */
import {
  type EmsActor,
  type EmsDepartment,
  holds,
  isChief,
  isHighStaffOf,
  isSeniorOf,
  staffLevel,
} from "./ems-roles";

export const ABSENCE_KINDS = ["break", "ic", "ooc"] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];
export const ABSENCE_KIND_TITLE: Record<AbsenceKind, string> = {
  break: "Перерыв",
  ic: "IC-отпуск",
  ooc: "OOC-отпуск",
};
export const isAbsenceKind = (v: unknown): v is AbsenceKind =>
  typeof v === "string" && (ABSENCE_KINDS as readonly string[]).includes(v);

export const ABSENCE_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type AbsenceStatus = (typeof ABSENCE_STATUSES)[number];

/** Что видит человек: статус плюс фаза одобренного по времени. */
export type AbsencePhase = "pending" | "upcoming" | "active" | "finished" | "rejected" | "cancelled";
export const ABSENCE_PHASE_TITLE: Record<AbsencePhase, string> = {
  pending: "На рассмотрении",
  upcoming: "Одобрено",
  active: "Идёт сейчас",
  finished: "Завершено",
  rejected: "Отклонено",
  cancelled: "Отменено",
};

export function absencePhase(
  a: { status: string; startsAt: Date; endsAt: Date },
  now = new Date(),
): AbsencePhase {
  if (a.status === "pending" || a.status === "rejected" || a.status === "cancelled") return a.status;
  const t = now.getTime();
  if (t < a.startsAt.getTime()) return "upcoming";
  return t < a.endsAt.getTime() ? "active" : "finished";
}

/** Архив — фильтр того же реестра: завершённые, отклонённые, отменённые. */
export const isAbsenceArchived = (p: AbsencePhase) =>
  p === "finished" || p === "rejected" || p === "cancelled";

// ---------------- Настройки (Ж4) ----------------

export interface AbsenceRules {
  /** Готовые варианты длительности перерыва, минут. */
  breakPresets: number[];
  /** Наибольшая длительность, минут — у перерыва; дней — у отпусков. null — без ограничения. */
  breakMaxMinutes: number | null;
  icMaxDays: number | null;
  oocMaxDays: number | null;
  note: string;
}

export const ABSENCE_LIMITS = {
  presets: 8,
  breakMinutes: 24 * 60,
  days: 365,
  note: 1000,
  reason: 1000,
  comment: 1000,
} as const;

export const DEFAULT_ABSENCE_RULES: AbsenceRules = {
  breakPresets: [15, 30, 60],
  breakMaxMinutes: null,
  icMaxDays: null,
  oocMaxDays: null,
  note: "",
};

export const ABSENCE_RULES_SCOPE = "ABS";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function limit(v: unknown, max: number, label: string): number | null | string {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > max)
    return `${label}: целое от 1 до ${max}.`;
  return n;
}

export function checkAbsenceRules(raw: unknown): AbsenceRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const presets = Array.isArray(raw.breakPresets) ? raw.breakPresets.map(Number) : [];
  if (presets.some((m) => !Number.isInteger(m) || m < 1 || m > ABSENCE_LIMITS.breakMinutes))
    return `Варианты перерыва — минуты от 1 до ${ABSENCE_LIMITS.breakMinutes}.`;
  const breakMax = limit(raw.breakMaxMinutes, ABSENCE_LIMITS.breakMinutes, "Перерыв, минут");
  if (typeof breakMax === "string") return breakMax;
  const ic = limit(raw.icMaxDays, ABSENCE_LIMITS.days, "IC-отпуск, дней");
  if (typeof ic === "string") return ic;
  const ooc = limit(raw.oocMaxDays, ABSENCE_LIMITS.days, "OOC-отпуск, дней");
  if (typeof ooc === "string") return ooc;
  const note = typeof raw.note === "string" ? raw.note.trim() : "";
  if (note.length > ABSENCE_LIMITS.note) return `Пояснение не длиннее ${ABSENCE_LIMITS.note} знаков.`;
  const uniq = [...new Set(presets)].sort((a, b) => a - b).slice(0, ABSENCE_LIMITS.presets);
  if (breakMax !== null && uniq.some((m) => m > breakMax)) return "Вариант перерыва длиннее наибольшего.";
  return { breakPresets: uniq, breakMaxMinutes: breakMax, icMaxDays: ic, oocMaxDays: ooc, note };
}

export function parseAbsenceRules(json: string | null | undefined): AbsenceRules {
  if (!json) return structuredClone(DEFAULT_ABSENCE_RULES);
  try {
    const r = checkAbsenceRules(JSON.parse(json));
    return typeof r === "string" ? structuredClone(DEFAULT_ABSENCE_RULES) : r;
  } catch {
    return structuredClone(DEFAULT_ABSENCE_RULES);
  }
}

/** Перерыв: с какой длительности его одобряет HAD и дольше какой нельзя, минут. */
export const BREAK_REVIEW_MINUTES = 60;
export const BREAK_MAX_MINUTES = 120;

/** Перерыв от часа: доказательства работы и одобрение HAD. */
export const isLongBreak = (a: { kind: string; startsAt: Date; endsAt: Date }): boolean =>
  a.kind === "break" && a.endsAt.getTime() - a.startsAt.getTime() >= BREAK_REVIEW_MINUTES * 60_000;

/** Наибольшая длительность вида, мс; null — без ограничения. */
export function absenceMaxMs(kind: AbsenceKind, rules: AbsenceRules): number | null {
  if (kind === "break")
    return Math.min(rules.breakMaxMinutes ?? BREAK_MAX_MINUTES, BREAK_MAX_MINUTES) * 60_000;
  const days = kind === "ic" ? rules.icMaxDays : rules.oocMaxDays;
  return days === null ? null : days * 86_400_000;
}

/** Длительности перерыва на выбор (№103): варианты из настроек, 1,5 и 2 часа — не дольше наибольшей. */
export function breakOptions(rules: AbsenceRules): number[] {
  const max = absenceMaxMs("break", rules)! / 60_000;
  const list = [...new Set([...rules.breakPresets, 90, 120])].filter((m) => m <= max).sort((a, b) => a - b);
  return list.length ? list : [max];
}

// ---------------- Заявка ----------------

/** «ГГГГ-ММ-ДДTЧЧ:ММ» из поля формы — время по МСК. */
export function parseMskLocal(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}:00+03:00`);
  return Number.isNaN(t) ? null : new Date(t);
}

/** Обратно для поля формы: момент → «ГГГГ-ММ-ДДTЧЧ:ММ» по МСК. */
export const toMskLocal = (d: Date): string =>
  new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 16);

export interface AbsenceDraft {
  kind: AbsenceKind;
  startsAt: Date;
  endsAt: Date;
  reason: string;
  /** Скриншот планшета (перерыв): ключи файлов. */
  files: string[];
}

/**
 * Заявка из формы. Перерыв — начало и минуты (или конец); отпуск — начало и конец. Начало не раньше
 * чем 10 минут назад (перерыв берут «сейчас»), конец позже начала, длительность — в пределах настройки.
 */
export function checkAbsenceDraft(
  raw: unknown,
  rules: AbsenceRules,
  mediaKey: RegExp,
  now = new Date(),
): AbsenceDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (!isAbsenceKind(raw.kind)) return "Выберите вид отсутствия.";
  const kind = raw.kind;
  const startsAt = parseMskLocal(raw.startsAt);
  if (!startsAt) return "Укажите начало.";
  let endsAt = parseMskLocal(raw.endsAt);
  if (kind === "break" && raw.minutes !== undefined && raw.minutes !== null && raw.minutes !== "") {
    const m = Number(raw.minutes);
    if (!Number.isInteger(m) || m < 1 || m > ABSENCE_LIMITS.breakMinutes)
      return "Длительность перерыва — в минутах.";
    endsAt = new Date(startsAt.getTime() + m * 60_000);
  }
  if (!endsAt) return "Укажите окончание.";
  if (endsAt.getTime() <= startsAt.getTime()) return "Окончание должно быть позже начала.";
  if (startsAt.getTime() < now.getTime() - 10 * 60_000) return "Начало уже прошло.";
  const max = absenceMaxMs(kind, rules);
  if (max !== null && endsAt.getTime() - startsAt.getTime() > max)
    return kind === "break"
      ? `Перерыв — не дольше ${max / 60_000} минут. Нужно больше — подайте отпуск.`
      : "Дольше, чем разрешено настройкой.";
  const reason = typeof raw.reason === "string" ? raw.reason.replace(/\r\n/g, "\n").trim() : "";
  if (kind !== "break" && !reason) return "Напишите причину.";
  if (reason.length > ABSENCE_LIMITS.reason) return `Причина не длиннее ${ABSENCE_LIMITS.reason} знаков.`;
  const files = Array.isArray(raw.files) ? [...new Set(raw.files.filter((f) => typeof f === "string"))] : [];
  if (files.some((f) => !mediaKey.test(f))) return "Файл не найден: загрузите его заново.";
  if (kind === "break" && !files.length)
    return isLongBreak({ kind, startsAt, endsAt })
      ? "Прикрепите доказательства работы."
      : "Прикрепите скриншот игрового планшета.";
  if (files.length > 5) return "Не больше 5 файлов.";
  return { kind, startsAt, endsAt, reason, files };
}

/** Сколько дней длится отсутствие: неполные сутки — день. */
export const absenceDays = (a: { startsAt: Date; endsAt: Date }): number =>
  Math.max(0, Math.ceil((a.endsAt.getTime() - a.startsAt.getTime()) / 86_400_000));

/** «1 день», «3 дня», «11 дней». */
export function daysText(n: number): string {
  const d = n % 10;
  const teen = n % 100 >= 11 && n % 100 <= 14;
  return `${n} ${!teen && d === 1 ? "день" : !teen && d >= 2 && d <= 4 ? "дня" : "дней"}`;
}

/** Пересекаются ли периоды [a, b) и [c, d). */
export const overlaps = (a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }) =>
  a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime();

/** Продление: новое окончание позже прежнего и в пределах наибольшей длительности. */
export function checkExtension(
  a: { kind: string; startsAt: Date; endsAt: Date; status: string },
  newEnd: Date | null,
  rules: AbsenceRules,
  now = new Date(),
): string | null {
  if (a.status !== "approved" || a.endsAt.getTime() <= now.getTime())
    return "Продлить можно только действующее или будущее.";
  if (!newEnd || newEnd.getTime() <= a.endsAt.getTime()) return "Новое окончание должно быть позже прежнего.";
  const max = isAbsenceKind(a.kind) ? absenceMaxMs(a.kind, rules) : null;
  if (max !== null && newEnd.getTime() - a.startsAt.getTime() > max)
    return "Продление больше разрешённого максимума.";
  return null;
}

// ---------------- Согласования ----------------

/**
 * Кто согласует отпуск (№96): had — любой HAD, had_sr — старший состав HAD (от инструктора), had_dep — Dep Head,
 * Head, куратор HAD, dept — Dep Head, Head, куратор отдела автора, curator — его куратор, chief — CD/DCD.
 */
export const ABSENCE_SLOTS = ["dept", "curator", "had", "had_sr", "had_dep", "chief"] as const;
export type AbsenceSlot = (typeof ABSENCE_SLOTS)[number];
export const ABSENCE_SLOT_TITLE: Record<AbsenceSlot, string> = {
  dept: "Dep Head, Head или куратор отдела",
  curator: "Куратор отдела",
  had: "HAD",
  had_sr: "Старший состав HAD",
  had_dep: "Dep Head, Head или куратор HAD",
  chief: "CD/DCD",
};

/**
 * Этапы согласования отпуска по порядку (№96). `has` — есть ли кому дать согласование, кроме самого автора:
 * некому — этап пропускается, а не осталось ни одного — решают CD/DCD.
 */
export function absenceRoute(author: EmsActor, has: (slot: AbsenceSlot) => boolean): AbsenceSlot[] {
  const level = staffLevel(author);
  let route: AbsenceSlot[];
  if (level >= 4) route = ["chief"];
  else if (level >= 2) route = ["curator", "chief"];
  else if (level === 1) route = holds(author, "instructor", "HAD") ? ["had_dep"] : ["dept", "had"];
  else route = author.departments.has("HAD") ? ["had_sr"] : ["had"];
  const open = route.filter((s) => s === "chief" || s === "had" || has(s));
  return open.length ? open : ["chief"];
}

/** Нужен ли по порядку куратор отдела: его отсутствие фиксируется в заявке (№96). */
export const wantsCurator = (author: EmsActor): boolean => {
  const level = staffLevel(author);
  return level === 2 || level === 3;
};

/** Согласования показываем и храним по этапам, если их несколько или решают CD/DCD. */
export const isStagedRoute = (route: readonly AbsenceSlot[]): boolean =>
  route.length > 1 || route[0] === "chief";

/** Может ли человек дать согласование; department — отдел автора. */
export function givesAbsenceSlot(a: EmsActor, slot: AbsenceSlot, department: EmsDepartment | null): boolean {
  const senior = (d: EmsDepartment) =>
    holds(a, "dep_head", d) || holds(a, "head", d) || holds(a, "curator", d);
  switch (slot) {
    case "dept":
      return !!department && senior(department);
    case "curator":
      return !!department && holds(a, "curator", department);
    case "had":
      return a.departments.has("HAD") || isSeniorOf(a, "HAD");
    case "had_sr":
      return isSeniorOf(a, "HAD");
    case "had_dep":
      return senior("HAD") || (isHighStaffOf(a, "HAD") && !holds(a, "instructor", "HAD"));
    case "chief":
      return isChief(a);
  }
}

/** Чья сейчас очередь; null — согласовали все. */
export const nextAbsenceSlot = (
  route: readonly AbsenceSlot[],
  given: readonly string[],
): AbsenceSlot | null => route.find((s) => !given.includes(s)) ?? null;

export const ABSENCE_ACTION_TITLE: Record<string, string> = {
  create: "Подано",
  no_curator: "Куратора отдела нет — сразу CD/DCD",
  auto: "Перерыв начат — действует сразу",
  approve: "Одобрено",
  reject: "Отклонено",
  slot: "Согласовано",
  cancel: "Отменено сотрудником",
  revoke: "Отпуск отменён",
  change: "Окончание изменил администратор",
  admin_cancel: "Отменено администратором",
  end: "Завершено досрочно",
  extend: "Продлено",
  extend_request: "Запрошено продление",
  extend_approve: "Продление одобрено",
  extend_reject: "Продление отклонено",
};
