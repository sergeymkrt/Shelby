/**
 * Общий календарь А2 (решено 2026-12-05, этап 11).
 *
 * - Видимость события: «Личное» (автор и техадминистратор, №77), «Отдел», «Весь EMS», «Открытое» (видят и гости сайта).
 * - Без согласования публикуют: руководство (CD/DCD/ACD) — любое, «Открытое» — только оно; HighStaff
 *   и кураторы — своего отдела и всего EMS. Остальные сотрудники предлагают событие отдела или EMS —
 *   его согласует HighStaff отдела или руководство. Права — объект `events` в `emsCan`.
 * - Событие можно повторять каждую неделю (по умолчанию — нет), до даты или без конца.
 * - «Пойду» — у служебных событий; список участников видят автор и руководство.
 * - Напоминание ставит сам человек на своё событие или то, куда идёт: за 15 минут, час или день.
 * - Автоматические события собираются из данных сайта: окно недельников, проверки PSID, отпуска,
 *   сроки отработок, экзамены, сроки ответа на запрос о работе, свой крайний срок повышения (№78).
 */
import { parseMskLocal } from "./absences";
import { type EmsDepartment, isEmsDepartment } from "./ems-roles";

export const CALENDAR_SCOPES = ["personal", "department", "ems", "open"] as const;
export type CalendarScope = (typeof CALENDAR_SCOPES)[number];
/** Видимость служебного события — для прав (`eventScope` в `emsCan`). */
export type CalendarPublicScope = Exclude<CalendarScope, "personal">;
export const CALENDAR_SCOPE_TITLE: Record<CalendarScope, string> = {
  personal: "Личное",
  department: "Отдел",
  ems: "Весь EMS",
  open: "Открытое",
};
export const isCalendarScope = (v: unknown): v is CalendarScope =>
  typeof v === "string" && (CALENDAR_SCOPES as readonly string[]).includes(v);

/** published — в календаре; pending — ждёт согласования; rejected — не согласовано; cancelled — отменено. */
export const CALENDAR_STATUSES = ["published", "pending", "rejected", "cancelled"] as const;
export type CalendarStatus = (typeof CALENDAR_STATUSES)[number];
export const CALENDAR_STATUS_TITLE: Record<CalendarStatus, string> = {
  published: "Опубликовано",
  pending: "На согласовании",
  rejected: "Не согласовано",
  cancelled: "Отменено",
};

/** За сколько минут можно поставить напоминание. */
export const CALENDAR_REMINDERS = [15, 60, 1440] as const;
export type CalendarReminder = (typeof CALENDAR_REMINDERS)[number];
export const CALENDAR_REMINDER_TITLE: Record<CalendarReminder, string> = {
  15: "за 15 минут",
  60: "за час",
  1440: "за день",
};
export const isCalendarReminder = (v: unknown): v is CalendarReminder =>
  typeof v === "number" && (CALENDAR_REMINDERS as readonly number[]).includes(v);

export const CALENDAR_LIMITS = {
  title: 100,
  description: 2000,
  location: 100,
  comment: 500,
  /** Самое длинное событие, часов. */
  maxHours: 14 * 24,
  /** Сколько дней вперёд можно назначить начало. */
  aheadDays: 366,
} as const;

/** Виды записей в календаре: созданные людьми и автоматические. */
export const CALENDAR_KINDS = [
  "event",
  "weekly",
  "psid",
  "absence",
  "punishment",
  "exam",
  "work",
  "promotion",
  "game",
] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];
export const CALENDAR_KIND_TITLE: Record<CalendarKind, string> = {
  event: "События",
  weekly: "Недельники",
  psid: "Проверки PSID",
  absence: "Отпуска",
  punishment: "Отработки",
  exam: "Экзамены",
  work: "Запросы о работе",
  promotion: "Повышения",
  game: "Игры семьи",
};
export const isCalendarKind = (v: unknown): v is CalendarKind =>
  typeof v === "string" && (CALENDAR_KINDS as readonly string[]).includes(v);

// ---------------- Время (МСК) ----------------

const MSK_MS = 3 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
const WEEK_MS = 7 * DAY_MS;

/** 00:00 МСК дня, в который попадает момент. */
export function mskDayStart(at: Date): Date {
  const msk = new Date(at.getTime() + MSK_MS);
  return new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate()) - MSK_MS);
}

/** «ГГГГ-ММ-ДД» по МСК. */
export const mskDateKey = (at: Date): string => new Date(at.getTime() + MSK_MS).toISOString().slice(0, 10);

/** «ГГГГ-ММ-ДД» → 00:00 МСК этого дня; неверное — null. */
export function parseMskDate(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00+03:00`);
  return Number.isNaN(t) || mskDateKey(new Date(t)) !== v ? null : new Date(t);
}

export const CALENDAR_VIEWS = ["month", "week", "day"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];
export const CALENDAR_VIEW_TITLE: Record<CalendarView, string> = {
  month: "Месяц",
  week: "Неделя",
  day: "День",
};
export const isCalendarView = (v: unknown): v is CalendarView =>
  typeof v === "string" && (CALENDAR_VIEWS as readonly string[]).includes(v);

const mondayOf = (day: Date): Date => {
  const dow = (new Date(day.getTime() + MSK_MS).getUTCDay() + 6) % 7;
  return new Date(day.getTime() - dow * DAY_MS);
};

/**
 * Что показать: месяц — недели с понедельника, накрывающие весь месяц; неделя — ПН–ВС; день — сутки.
 * Все границы — 00:00 МСК. `days` — начала дней сетки.
 */
export function calendarRange(view: CalendarView, anchor: Date): { from: Date; to: Date; days: Date[] } {
  const day = mskDayStart(anchor);
  let from: Date;
  let to: Date;
  if (view === "day") {
    from = day;
    to = new Date(day.getTime() + DAY_MS);
  } else if (view === "week") {
    from = mondayOf(day);
    to = new Date(from.getTime() + WEEK_MS);
  } else {
    const msk = new Date(day.getTime() + MSK_MS);
    const first = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), 1) - MSK_MS);
    const next = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth() + 1, 1) - MSK_MS);
    from = mondayOf(first);
    const lastMonday = mondayOf(new Date(next.getTime() - DAY_MS));
    to = new Date(lastMonday.getTime() + WEEK_MS);
  }
  const days: Date[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += DAY_MS) days.push(new Date(t));
  return { from, to, days };
}

/** Соседний период: dir = -1 или 1. */
export function shiftAnchor(view: CalendarView, anchor: Date, dir: -1 | 1): Date {
  const day = mskDayStart(anchor);
  if (view === "day") return new Date(day.getTime() + dir * DAY_MS);
  if (view === "week") return new Date(day.getTime() + dir * WEEK_MS);
  const msk = new Date(day.getTime() + MSK_MS);
  return new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth() + dir, 1) - MSK_MS);
}

/** Окна недельников (ЧТ 00:00 — СБ 23:59 МСК), пересекающие период. */
export function weeklyWindowsIn(from: Date, to: Date): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  for (let w = mondayOf(mskDayStart(from)).getTime(); w < to.getTime(); w += WEEK_MS) {
    const start = w + 3 * DAY_MS;
    const end = start + 3 * DAY_MS;
    if (start < to.getTime() && end > from.getTime())
      out.push({ start: new Date(start), end: new Date(end) });
  }
  return out;
}

export interface CalendarTiming {
  startsAt: Date;
  endsAt: Date;
  repeatWeekly: boolean;
  repeatUntil: Date | null;
}

/** Разы события, пересекающие период [from, to). Повтор — каждую неделю, пока не наступит repeatUntil. */
export function occurrencesOf(e: CalendarTiming, from: Date, to: Date): { start: Date; end: Date }[] {
  const s = e.startsAt.getTime();
  const len = e.endsAt.getTime() - s;
  if (!e.repeatWeekly)
    return s < to.getTime() && s + len > from.getTime() ? [{ start: e.startsAt, end: e.endsAt }] : [];
  const out: { start: Date; end: Date }[] = [];
  const until = e.repeatUntil?.getTime() ?? Number.POSITIVE_INFINITY;
  let k = Math.max(0, Math.floor((from.getTime() - len - s) / WEEK_MS));
  for (let i = 0; i < 600; i++, k++) {
    const start = s + k * WEEK_MS;
    if (start >= to.getTime() || start > until) break;
    if (start + len > from.getTime()) out.push({ start: new Date(start), end: new Date(start + len) });
  }
  return out;
}

// ---------------- Ввод ----------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

export interface CalendarDraft extends CalendarTiming {
  title: string;
  description: string;
  location: string;
  scope: CalendarScope;
  department: EmsDepartment | null;
}

/**
 * Событие из формы: название, время по МСК («ГГГГ-ММ-ДДTЧЧ:ММ»), видимость и отдел (для «Отдела»),
 * повтор каждую неделю до даты «ГГГГ-ММ-ДД» (включительно) или без конца. Новое событие не может
 * целиком быть в прошлом.
 */
export function checkCalendarEvent(raw: unknown, now = new Date()): CalendarDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const title = text(raw.title);
  if (!title) return "Укажите название.";
  if (title.length > CALENDAR_LIMITS.title) return `Название не длиннее ${CALENDAR_LIMITS.title} знаков.`;
  const description = text(raw.description);
  if (description.length > CALENDAR_LIMITS.description)
    return `Описание не длиннее ${CALENDAR_LIMITS.description} знаков.`;
  const location = text(raw.location);
  if (location.length > CALENDAR_LIMITS.location)
    return `Место не длиннее ${CALENDAR_LIMITS.location} знаков.`;
  const startsAt = parseMskLocal(raw.startsAt);
  if (!startsAt) return "Укажите начало.";
  const endsAt = parseMskLocal(raw.endsAt);
  if (!endsAt || endsAt.getTime() <= startsAt.getTime()) return "Конец — позже начала.";
  if (endsAt.getTime() - startsAt.getTime() > CALENDAR_LIMITS.maxHours * 3_600_000)
    return `Событие не длиннее ${CALENDAR_LIMITS.maxHours / 24} дней.`;
  if (startsAt.getTime() > now.getTime() + CALENDAR_LIMITS.aheadDays * DAY_MS)
    return "Начало — не дальше чем через год.";
  if (!isCalendarScope(raw.scope)) return "Выберите, кому видно событие.";
  const scope = raw.scope;
  let department: EmsDepartment | null = null;
  if (scope === "department") {
    if (!isEmsDepartment(raw.department)) return "Выберите отдел.";
    department = raw.department;
  }
  const repeatWeekly = raw.repeatWeekly === true;
  let repeatUntil: Date | null = null;
  if (repeatWeekly) {
    if (endsAt.getTime() - startsAt.getTime() > WEEK_MS) return "Повторяющееся событие — не длиннее недели.";
    if (raw.repeatUntil !== undefined && raw.repeatUntil !== null && raw.repeatUntil !== "") {
      const day = parseMskDate(raw.repeatUntil);
      if (!day) return "Укажите дату, до которой повторять.";
      repeatUntil = new Date(day.getTime() + DAY_MS - 60_000);
      if (repeatUntil.getTime() < startsAt.getTime()) return "Повторять до даты не раньше начала.";
    }
  }
  const timing = { startsAt, endsAt, repeatWeekly, repeatUntil };
  if (!occurrencesOf(timing, now, new Date(8.64e15)).length) return "Событие уже прошло.";
  return { title, description, location, scope, department, ...timing };
}

/** Решение по предложенному событию: отказ — с комментарием. */
export function checkCalendarDecision(raw: unknown): { approve: boolean; comment: string } | string {
  if (!isObj(raw) || typeof raw.approve !== "boolean") return "Решение не прочитано.";
  const comment = text(raw.comment);
  if (comment.length > CALENDAR_LIMITS.comment)
    return `Комментарий не длиннее ${CALENDAR_LIMITS.comment} знаков.`;
  if (!raw.approve && !comment) return "При отказе напишите причину.";
  return { approve: raw.approve, comment };
}

/** Ближайший раз события не раньше from (с учётом повтора); null — больше не будет. */
export function nextOccurrence(e: CalendarTiming, from: Date): { start: Date; end: Date } | null {
  const horizon = new Date(from.getTime() + 2 * WEEK_MS + (e.endsAt.getTime() - e.startsAt.getTime()));
  const list = occurrencesOf(e, from, e.repeatWeekly ? horizon : new Date(8.64e15));
  return list.find((o) => o.start.getTime() >= from.getTime()) ?? null;
}
