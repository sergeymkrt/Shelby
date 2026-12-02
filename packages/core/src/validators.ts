/**
 * Проверка и очистка ввода. Повторяет utils/validators.py старого бота: весь ввод пользователя
 * проходит через эти функции перед записью в базу или в название ветки.
 * Длины считаются в символах Unicode (как len() в Python), а не в UTF-16.
 */
import { CATEGORY_ALIASES, LOG_CATEGORIES, LOG_DEFAULT_KEY } from "./config";

// Пробельные символы для Python str.strip()/split(): не совпадают с trim() в JS (\x1c–\x1f и \x85 — да, \uFEFF — нет).
export const PY_SPACE =
  "\t\n\x0b\x0c\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000";
/** Python str.split() без аргументов: разделитель — подряд идущие пробельные символы. */
export const PY_SPLIT = new RegExp(`[${PY_SPACE}]+`);
const PY_STRIP = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, "g");

/** Python str.strip() без аргументов. */
export function pyStrip(text: string): string {
  return text.replace(PY_STRIP, "");
}

const TRUE_WORDS = new Set(["1", "true", "yes", "y", "да", "истина", "вкл", "on"]);

export function parseBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  return TRUE_WORDS.has(pyStrip(String(value)).toLowerCase());
}

export function normalizeLogCategory(value: string | null | undefined): string | null {
  const text = pyStrip(String(value ?? "")).toLowerCase();
  const mapped = CATEGORY_ALIASES[text] ?? text;
  if ((LOG_CATEGORIES as readonly string[]).includes(mapped) || mapped === LOG_DEFAULT_KEY) return mapped;
  return null;
}

/** Первые n символов Unicode (Python text[:n]). */
export function sliceChars(text: string, n: number): string {
  const chars = Array.from(text);
  return chars.length <= n ? text : chars.slice(0, n).join("");
}

export function charLength(text: string): number {
  return Array.from(text).length;
}

// Python str.isprintable(): непечатаемы категории Cc, Cf, Cs, Co, Cn, Zl, Zp и Zs, кроме обычного пробела.
const NON_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]|(?! )\p{Zs}/u;

export function sanitizeSingleLine(text: unknown, maxLen = 100): string {
  let value = String(text ?? "")
    .replaceAll("\r", " ")
    .replaceAll("\n", " ")
    .replaceAll("\t", " ");
  value = Array.from(value)
    .filter((ch) => !NON_PRINTABLE.test(ch))
    .join("");
  value = value.replace(/\s+/gu, " ").trim();
  if (charLength(value) > maxLen) value = sliceChars(value, maxLen).trim();
  return value;
}

export function sanitizeThreadName(text: unknown): string {
  return sanitizeSingleLine(text, 100) || "Заявка";
}

const DECIMAL_DIGIT = /^\p{Nd}$/u;

/**
 * Значение десятичной цифры Unicode (как int() в Python: «٣» → 3). Цифры идут блоками по 10 подряд
 * от нуля, а блоки бывают смежными, поэтому значение — расстояние от начала непрерывного ряда по модулю 10.
 */
function digitValue(ch: string): number {
  let start = ch.codePointAt(0)!;
  while (DECIMAL_DIGIT.test(String.fromCodePoint(start - 1))) start--;
  return (ch.codePointAt(0)! - start) % 10;
}

/** Целое из строки десятичных цифр любой письменности (Python str.isdigit() + int()), иначе null. */
export function parseDigits(raw: string): number | null {
  const chars = Array.from(raw);
  if (chars.length === 0 || !chars.every((ch) => DECIMAL_DIGIT.test(ch))) return null;
  return chars.reduce((total, ch) => total * 10 + digitValue(ch), 0);
}

/** Возраст из анкеты: [возраст, null] или [null, текст ошибки]. */
export function parseAge(text: unknown): [number, null] | [null, string] {
  const raw = pyStrip(String(text ?? ""));
  const age = parseDigits(raw);
  if (age === null) return [null, "Возраст должен быть числом."];
  if (!(age > 0 && age <= 120)) return [null, "Некорректный возраст."];
  return [age, null];
}

/** ID пользователя из числа или упоминания <@123>, <@!123>. ID — строка. */
export function parseUserId(text: unknown): string | null {
  const raw = pyStrip(String(text ?? ""));
  const match = /^(?:<@!?(\d+)>|(\d+))$/.exec(raw);
  if (!match) return null;
  // int() в Python убирает ведущие нули.
  return BigInt(match[1] ?? match[2]!).toString();
}

const UNIT_MS: Record<string, number> = {};
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
for (const unit of ["м", "мин", "минута", "минуты", "minute", "minutes", "m"]) UNIT_MS[unit] = MINUTE;
for (const unit of ["ч", "час", "часа", "hour", "hours", "h"]) UNIT_MS[unit] = HOUR;
for (const unit of ["д", "день", "дня", "day", "days", "d"]) UNIT_MS[unit] = DAY;
for (const unit of ["нед", "неделя", "недели", "week", "weeks", "w"]) UNIT_MS[unit] = 7 * DAY;

const MAX_DURATION_MS = 28 * DAY;

/** Длительность мута: «10m», «1h», «10мин», «1 час». Миллисекунды или null; не больше 28 дней. */
export function parseDuration(text: unknown): number | null {
  const value = pyStrip(String(text ?? "")).toLowerCase();
  const match = /^(\d+)\s*([a-zа-я]+)$/.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = UNIT_MS[match[2]!];
  if (amount <= 0 || unit === undefined) return null;
  const ms = amount * unit;
  if (!Number.isFinite(ms) || ms > MAX_DURATION_MS) return null;
  return ms;
}

/** Сравнение строк по кодовым точкам, как в Python (`<` у строк JS сравнивает единицы UTF-16). */
export function comparePy(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

/** Сравнение Discord ID как чисел (int в Python). */
export function compareIds(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
