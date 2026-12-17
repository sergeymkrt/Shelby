/**
 * Напоминания (ТЗ веб-панели, раздел 9): расписания в часовом поясе сервера и напоминания о контрактах.
 *
 * Время хранится в UTC (ISO, `toISOString`), расписание — в местном времени пояса `server_timezone`.
 * Виды: разово (дата и время), ежедневно (время), еженедельно (дни недели и время), интервал (каждые N минут
 * от даты начала).
 */

export const REMINDER_KINDS = ["once", "daily", "weekly", "interval"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];
export const REMINDER_KIND_LABELS: Readonly<Record<ReminderKind, string>> = {
  once: "Разово",
  daily: "Ежедневно",
  weekly: "Еженедельно",
  interval: "Произвольно: каждые N минут",
};
/** Дни недели: 1 — понедельник … 7 — воскресенье. */
export const WEEKDAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] as const;

export interface ReminderSchedule {
  kind: ReminderKind;
  /** once, interval: «YYYY-MM-DDTHH:MM» в поясе сервера. */
  at?: string;
  /** daily, weekly: «HH:MM». */
  time?: string;
  /** weekly: 1–7. */
  weekdays?: number[];
  /** interval: минуты. */
  every?: number;
}

interface Parts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  /** 1 — понедельник … 7 — воскресенье */
  wd: number;
}

const WD: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Местные дата и время момента в поясе. */
export function zonedParts(date: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, mi: +p.minute!, wd: WD[p.weekday!]! };
}

/** Момент UTC для местного времени в поясе (для несуществующего при переходе часов — ближайший после). */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(t), tz);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    t += guess - shown;
  }
  return new Date(t);
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const AT_RE = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

function parseAt(at: string): [number, number, number, number, number] | null {
  const m = AT_RE.exec(at);
  return m ? [+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!] : null;
}

/** Следующий момент отправки строго после `after`; null — больше не будет (разовое прошло). */
export function nextRun(s: ReminderSchedule, after: Date, tz: string): Date | null {
  if (s.kind === "once") {
    const a = parseAt(s.at ?? "");
    if (!a) return null;
    const t = zonedToUtc(...a, tz);
    return t > after ? t : null;
  }
  if (s.kind === "interval") {
    const a = parseAt(s.at ?? "");
    const every = s.every ?? 0;
    if (!a || every < 1) return null;
    const start = zonedToUtc(...a, tz).getTime();
    if (start > after.getTime()) return new Date(start);
    const n = Math.floor((after.getTime() - start) / (every * 60_000)) + 1;
    return new Date(start + n * every * 60_000);
  }
  const tm = TIME_RE.exec(s.time ?? "");
  if (!tm) return null;
  const days = s.kind === "weekly" ? new Set(s.weekdays ?? []) : null;
  if (days && !days.size) return null;
  const local = zonedParts(after, tz);
  for (let i = 0; i <= 8; i++) {
    const base = new Date(Date.UTC(local.y, local.m - 1, local.d + i));
    const wd = ((base.getUTCDay() + 6) % 7) + 1;
    if (days && !days.has(wd)) continue;
    const t = zonedToUtc(
      base.getUTCFullYear(),
      base.getUTCMonth() + 1,
      base.getUTCDate(),
      +tm[1]!,
      +tm[2]!,
      tz,
    );
    if (t > after) return t;
  }
  return null;
}

/** Проверить расписание с сайта. */
export function checkSchedule(
  input: Record<string, unknown>,
): { value: ReminderSchedule } | { error: string } {
  const kind = input.kind;
  if (!(REMINDER_KINDS as readonly string[]).includes(String(kind))) return { error: "Выберите расписание." };
  const k = kind as ReminderKind;
  if (k === "once" || k === "interval") {
    const at = String(input.at ?? "");
    if (!parseAt(at)) return { error: "Дата и время в формате ГГГГ-ММ-ДДTЧЧ:ММ." };
    if (k === "once") return { value: { kind: k, at } };
    const every = Number(input.every);
    if (!Number.isInteger(every) || every < 5 || every > 60 * 24 * 90)
      return { error: "Интервал: от 5 минут до 90 дней (в минутах)." };
    return { value: { kind: k, at, every } };
  }
  const time = String(input.time ?? "");
  if (!TIME_RE.test(time)) return { error: "Время в формате ЧЧ:ММ." };
  if (k === "daily") return { value: { kind: k, time } };
  const weekdays = [
    ...new Set(
      (Array.isArray(input.weekdays) ? input.weekdays : []).map(Number).filter((n) => n >= 1 && n <= 7),
    ),
  ].sort();
  if (!weekdays.length) return { error: "Выберите хотя бы один день недели." };
  return { value: { kind: k, time, weekdays } };
}

export function parseSchedule(raw: unknown): ReminderSchedule | null {
  if (!raw || typeof raw !== "object") return null;
  const res = checkSchedule(raw as Record<string, unknown>);
  return "value" in res ? res.value : null;
}

/** Расписание словами: «Еженедельно: Пн, Ср в 18:00». */
export function describeSchedule(s: ReminderSchedule): string {
  switch (s.kind) {
    case "once":
      return `Разово: ${s.at!.replace("T", " ")}`;
    case "daily":
      return `Ежедневно в ${s.time}`;
    case "weekly":
      return `Еженедельно: ${s.weekdays!.map((d) => WEEKDAY_LABELS[d - 1]).join(", ")} в ${s.time}`;
    case "interval": {
      const e = s.every!;
      const every = e % 1440 === 0 ? `${e / 1440} дн.` : e % 60 === 0 ? `${e / 60} ч` : `${e} мин.`;
      return `Каждые ${every} с ${s.at!.replace("T", " ")}`;
    }
  }
}

// ---------------- Напоминания о контрактах ----------------

/**
 * Напоминания сдать контракт (`contract_reminders`): дедлайн — день недели и время в поясе сервера
 * (в боте своего дедлайна нет, его задаёт администратор), за сколько часов напомнить, текст.
 */
export interface ContractReminders {
  enabled: boolean;
  weekday: number;
  time: string;
  /** За сколько часов до дедлайна, по убыванию: [24, 2]. */
  before: number[];
  title: string;
  text: string;
}

export const DEFAULT_CONTRACT_REMINDERS: ContractReminders = {
  enabled: false,
  weekday: 7,
  time: "20:00",
  before: [24, 2],
  title: "⏰ Сдайте контракты",
  text: "До конца приёма отчётов осталось {left}. Дедлайн — {deadline}.",
};
export const CONTRACT_REMINDER_VARS: Readonly<Record<string, string>> = {
  left: "сколько осталось («24 ч»)",
  deadline: "дата и время дедлайна",
};

export function parseContractReminders(raw: unknown): ContractReminders {
  const x = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_CONTRACT_REMINDERS;
  const before = Array.isArray(x.before)
    ? [...new Set(x.before.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 168))].sort(
        (a, b) => b - a,
      )
    : d.before;
  return {
    enabled: x.enabled === true,
    weekday:
      Number.isInteger(x.weekday) && (x.weekday as number) >= 1 && (x.weekday as number) <= 7
        ? (x.weekday as number)
        : d.weekday,
    time: typeof x.time === "string" && TIME_RE.test(x.time) ? x.time : d.time,
    before: before.length ? before : d.before,
    title: typeof x.title === "string" && x.title.trim() ? x.title : d.title,
    text: typeof x.text === "string" && x.text.trim() ? x.text : d.text,
  };
}

/** Ближайший дедлайн строго после `after`. */
export function nextDeadline(c: Pick<ContractReminders, "weekday" | "time">, after: Date, tz: string): Date {
  return nextRun({ kind: "weekly", weekdays: [c.weekday], time: c.time }, after, tz)!;
}

/**
 * Какие напоминания пора отправить: дедлайн и «за N часов», момент которых в (since, now].
 * Ключ `дедлайн|часы` — чтобы не отправить одно напоминание дважды.
 */
export function dueContractReminders(
  c: ContractReminders,
  since: Date,
  now: Date,
  tz: string,
): { key: string; deadline: Date; hours: number }[] {
  if (!c.enabled) return [];
  const out: { key: string; deadline: Date; hours: number }[] = [];
  const maxBefore = Math.max(...c.before) * 3_600_000;
  let deadline = nextDeadline(c, new Date(since.getTime() - 1), tz);
  for (let i = 0; i < 3 && deadline.getTime() - maxBefore <= now.getTime(); i++) {
    for (const h of c.before) {
      const at = deadline.getTime() - h * 3_600_000;
      if (at > since.getTime() && at <= now.getTime())
        out.push({ key: `${deadline.toISOString()}|${h}`, deadline, hours: h });
    }
    deadline = nextDeadline(c, deadline, tz);
  }
  return out;
}

export function checkContractReminders(
  input: Record<string, unknown>,
): { value: ContractReminders } | { error: string } {
  const weekday = Number(input.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) return { error: "Выберите день дедлайна." };
  const time = String(input.time ?? "");
  if (!TIME_RE.test(time)) return { error: "Время дедлайна в формате ЧЧ:ММ." };
  const before = [
    ...new Set(
      String(input.before ?? "")
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number),
    ),
  ];
  if (!before.length || before.some((n) => !Number.isInteger(n) || n < 1 || n > 168))
    return { error: "За сколько часов: целые числа от 1 до 168 через запятую." };
  if (before.length > 5) return { error: "Не больше 5 напоминаний до дедлайна." };
  const title = String(input.title ?? "").trim();
  const text = String(input.text ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!title || !text) return { error: "Заголовок и текст не могут быть пустыми." };
  if ([...title].length > 256 || [...text].length > 2000)
    return { error: "Заголовок до 256 символов, текст до 2000." };
  const bad = [...`${title} ${text}`.matchAll(/\{([a-z_]+)\}/g)]
    .map((m) => m[1]!)
    .filter((v) => !(v in CONTRACT_REMINDER_VARS));
  if (bad.length) return { error: `Нет переменных ${[...new Set(bad)].map((v) => `{${v}}`).join(", ")}.` };
  return {
    value: {
      enabled: input.enabled === true,
      weekday,
      time,
      before: before.sort((a, b) => b - a),
      title,
      text,
    },
  };
}

/** Часовой пояс сервера по умолчанию (`server_timezone`). */
export const DEFAULT_SERVER_TIMEZONE = "Europe/Moscow";

export function isTimezone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---------------- Напоминание с сайта ----------------

export const REMINDER_TARGETS = ["channel", "dm"] as const;
export type ReminderTarget = (typeof REMINDER_TARGETS)[number];
export const MAX_REMINDER_MENTIONS = 10;

export interface ReminderValue {
  title: string;
  text: string;
  color: number | null;
  target: ReminderTarget;
  channelId: string | null;
  userId: string | null;
  mentionRoles: string[];
  mentionUsers: string[];
  schedule: ReminderSchedule;
}

const SNOWFLAKE = /^\d{15,20}$/;
const idList = (v: unknown): string[] =>
  [...new Set((Array.isArray(v) ? v : []).map(String))].filter((x) => SNOWFLAKE.test(x));

/** Проверить напоминание с сайта (без проверки, что канал и люди есть на сервере). */
export function checkReminder(input: Record<string, unknown>): { value: ReminderValue } | { error: string } {
  const title = String(input.title ?? "").trim();
  const text = String(input.text ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!title) return { error: "Введите заголовок." };
  if (!text) return { error: "Введите текст напоминания." };
  if ([...title].length > 256 || [...text].length > 2000)
    return { error: "Заголовок до 256 символов, текст до 2000." };
  const hex = String(input.color ?? "").trim();
  if (hex && !/^#[0-9a-f]{6}$/i.test(hex)) return { error: "Цвет в формате #RRGGBB." };
  const target = String(input.target ?? "");
  if (!(REMINDER_TARGETS as readonly string[]).includes(target))
    return { error: "Выберите, куда отправлять." };
  const channelId = String(input.channelId ?? "");
  const userId = String(input.userId ?? "");
  if (target === "channel" && !SNOWFLAKE.test(channelId)) return { error: "Выберите канал." };
  if (target === "dm" && !SNOWFLAKE.test(userId)) return { error: "Выберите, кому писать в ЛС." };
  const mentionRoles = target === "dm" ? [] : idList(input.mentionRoles);
  const mentionUsers = target === "dm" ? [] : idList(input.mentionUsers);
  if (mentionRoles.length + mentionUsers.length > MAX_REMINDER_MENTIONS)
    return { error: `Не больше ${MAX_REMINDER_MENTIONS} упоминаний.` };
  const schedule = checkSchedule(
    input.schedule && typeof input.schedule === "object" ? (input.schedule as Record<string, unknown>) : {},
  );
  if ("error" in schedule) return schedule;
  return {
    value: {
      title,
      text,
      color: hex ? parseInt(hex.slice(1), 16) : null,
      target: target as ReminderTarget,
      channelId: target === "channel" ? channelId : null,
      userId: target === "dm" ? userId : null,
      mentionRoles,
      mentionUsers,
      schedule: schedule.value,
    },
  };
}
