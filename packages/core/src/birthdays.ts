/**
 * Дни рождения: разбор даты из анкеты, возраст, текст (utils/birthdays.py старого бота).
 * Год рождения необязателен: дата без года хранится в базе как «--ММ-ДД», а в коде — с годом-заглушкой
 * NO_YEAR (високосный, чтобы влезло 29 февраля).
 */
import { parseDigits, PY_SPACE, pyStrip } from "./validators";

export const DEFAULT_BIRTHDAY_TEXT =
  "🎉 {user}, семья поздравляет тебя с днём рождения! Тебе исполняется {age}.";
export const DEFAULT_BIRTHDAY_TIME = "10:00";
export const MAX_AGE = 120;
export const NO_YEAR = 4;

/** Дата без времени (datetime.date). */
export interface SimpleDate {
  year: number;
  month: number;
  day: number;
}

export function hasYear(date: SimpleDate): boolean {
  return date.year !== NO_YEAR;
}

/** date(year, month, day): null, если такой даты нет. */
export function makeDate(year: number, month: number, day: number): SimpleDate | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  // Date.UTC для годов 0–99 прибавляет 1900: считаем високосность сами.
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day <= days ? { year, month, day } : null;
}

function cmp(a: [number, number], b: [number, number]): number {
  return a[0] - b[0] || a[1] - b[1];
}

/** Полных лет на дату; null, если год рождения не указан. */
export function ageOn(birthday: SimpleDate, today: SimpleDate): number | null {
  if (!hasYear(birthday)) return null;
  return (
    today.year - birthday.year - (cmp([today.month, today.day], [birthday.month, birthday.day]) < 0 ? 1 : 0)
  );
}

// Разделитель даты [./\-\s] из Python: точка, слэш, дефис или пробельный символ (дефис — в конце класса).
const SEP = `[./${PY_SPACE}-]`;
const BIRTHDAY_RE = new RegExp(String.raw`^(\p{Nd}{1,2})${SEP}(\p{Nd}{1,2})(?:${SEP}(\p{Nd}{4}))?$`, "u");

/** Дата рождения «ДД.ММ» или «ДД.ММ.ГГГГ» (разделители . / - пробел): [дата, null] или [null, ошибка]. */
export function parseBirthday(text: unknown, today: SimpleDate): [SimpleDate, null] | [null, string] {
  const match = BIRTHDAY_RE.exec(pyStrip(String(text ?? "")));
  if (!match) return [null, "Дата рождения в формате ДД.ММ или ДД.ММ.ГГГГ, например 05.03 или 05.03.2004."];
  const day = parseDigits(match[1]!)!;
  const month = parseDigits(match[2]!)!;
  const year = match[3] ? parseDigits(match[3])! : NO_YEAR;
  const birthday = makeDate(year, month, day);
  if (!birthday) return [null, "Такой даты не существует."];
  if (!hasYear(birthday)) return [birthday, null];
  if (
    cmp([birthday.year, birthday.month * 100 + birthday.day], [today.year, today.month * 100 + today.day]) > 0
  ) {
    return [null, "Дата рождения не может быть в будущем."];
  }
  const age = ageOn(birthday, today)!;
  if (!(age > 0 && age <= MAX_AGE)) return [null, "Некорректная дата рождения."];
  return [birthday, null];
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Строка для базы: «YYYY-MM-DD» или «--MM-DD» без года. */
export function toIso(birthday: SimpleDate): string {
  return hasYear(birthday)
    ? `${pad(birthday.year, 4)}-${pad(birthday.month)}-${pad(birthday.day)}`
    : `--${pad(birthday.month)}-${pad(birthday.day)}`;
}

/** Дата из базы («YYYY-MM-DD» или «--MM-DD») или null. */
export function fromIso(value: unknown): SimpleDate | null {
  let text = value === null || value === undefined || value === false ? "" : String(value);
  if (!text) return null;
  if (text.startsWith("--")) text = `${pad(NO_YEAR, 4)}-${text.slice(2)}`;
  // date.fromisoformat (Python 3.11+): YYYY-MM-DD или YYYYMMDD.
  const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(text);
  if (!match || (text.includes("-") && text.length !== 10)) return null;
  return makeDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function formatBirthday(value: unknown): string {
  const birthday = fromIso(value);
  if (!birthday) return "—";
  return hasYear(birthday)
    ? `${pad(birthday.day)}.${pad(birthday.month)}.${pad(birthday.year, 4)}`
    : `${pad(birthday.day)}.${pad(birthday.month)}`;
}

/** Сегодня день рождения. Родившихся 29 февраля в невисокосный год поздравляем 28-го. */
export function isBirthday(birthday: SimpleDate, today: SimpleDate): boolean {
  if (birthday.month === today.month && birthday.day === today.day) return true;
  if (birthday.month === 2 && birthday.day === 29 && today.month === 2 && today.day === 28) {
    return makeDate(today.year, 2, 29) === null;
  }
  return false;
}

/** «21 год», «22 года», «25 лет». */
export function years(n: number): string {
  let word: string;
  if (n % 10 === 1 && n % 100 !== 11) word = "год";
  else if (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) word = "года";
  else word = "лет";
  return `${n} ${word}`;
}

/** Время «ЧЧ:ММ» в нормальном виде или null. */
export function parseTime(text: unknown): string | null {
  const match = /^(\p{Nd}{1,2})[:.](\p{Nd}{2})$/u.exec(pyStrip(String(text ?? "")));
  if (!match) return null;
  const hour = parseDigits(match[1]!)!;
  const minute = parseDigits(match[2]!)!;
  if (hour > 23 || minute > 59) return null;
  return `${pad(hour)}:${pad(minute)}`;
}

/** Сегодняшняя дата по Москве. */
export function mskToday(now: Date = new Date()): SimpleDate {
  const msk = new Date(now.getTime() + 3 * 3600 * 1000);
  return { year: msk.getUTCFullYear(), month: msk.getUTCMonth() + 1, day: msk.getUTCDate() };
}

/** Текст поздравления по шаблону: {user}, {name}, {age}, {server} (render_text). Замены — функциями: «$&» в имени не спецсимвол. */
export function renderBirthdayText(
  template: string,
  person: { mention: string; displayName: string },
  age: number | null,
  serverName: string,
): string {
  return template
    .replaceAll("{user}", () => person.mention)
    .replaceAll("{name}", () => person.displayName)
    .replaceAll("{age}", () => (age ? years(age) : "ещё один год"))
    .replaceAll("{server}", () => serverName);
}
