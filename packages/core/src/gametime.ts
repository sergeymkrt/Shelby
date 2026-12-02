/** Разбор времени начала игры для /игра (utils/gametime.py старого бота). Время московское (+03:00). */
import { PY_SPLIT, parseDigits, pyStrip } from "./validators";

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 86_400_000;
const MAX_AHEAD_MS = 30 * DAY_MS;

// \d в Python — любые десятичные цифры Unicode.
const PATTERN =
  /^(?:(?<day>\p{Nd}{1,2})[./](?<month>\p{Nd}{1,2})(?:[./](?<year>\p{Nd}{2,4}))?\s+)?(?<hour>\p{Nd}{1,2})[:.](?<minute>\p{Nd}{2})$/u;

/** Московское время year-month-day hour:minute как момент; null — такой даты нет (datetime бросил бы ValueError). */
function mskDate(year: number, month: number, day: number, hour: number, minute: number): Date | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  utc.setUTCHours(hour, minute, 0, 0);
  if (utc.getUTCMonth() !== month - 1) return null;
  return new Date(utc.getTime() - MSK_OFFSET_MS);
}

/** Части московского времени момента. */
function mskFields(date: Date) {
  const msk = new Date(date.getTime() + MSK_OFFSET_MS);
  return {
    year: msk.getUTCFullYear(),
    month: msk.getUTCMonth() + 1,
    day: msk.getUTCDate(),
    hour: msk.getUTCHours(),
    minute: msk.getUTCMinutes(),
    second: msk.getUTCSeconds(),
  };
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** datetime.isoformat() московского времени без долей секунды: 2026-11-16T17:00:00+03:00. */
export function mskIsoMinutes(date: Date): string {
  const f = mskFields(date);
  return `${pad(f.year, 4)}-${pad(f.month)}-${pad(f.day)}T${pad(f.hour)}:${pad(f.minute)}:${pad(f.second)}+03:00`;
}

/** strftime по Москве: поддерживает %d %m %Y %H %M. */
export function mskStrftime(date: Date, format: string): string {
  const f = mskFields(date);
  const map: Record<string, string> = {
    d: pad(f.day),
    m: pad(f.month),
    Y: pad(f.year, 4),
    H: pad(f.hour),
    M: pad(f.minute),
  };
  return format.replace(/%([dmYHM])/g, (_, k: string) => map[k]!);
}

/**
 * «17:00», «17.30», «18.11 17:00», «18.11.2026 17:00» → [время, null] или [null, ошибка].
 * Только время без даты: сегодня, а если оно уже прошло — завтра.
 */
export function parseStart(text: unknown, now: Date = new Date()): [Date, null] | [null, string] {
  const normalized = pyStrip(String(text ?? ""))
    .split(PY_SPLIT)
    .filter(Boolean)
    .join(" ");
  const match = PATTERN.exec(normalized);
  if (!match) return [null, "Время в формате `17:00` или `18.11 17:00` (по Москве)."];
  const g = match.groups!;
  const hour = parseDigits(g.hour!)!;
  const minute = parseDigits(g.minute!)!;
  if (hour > 23 || minute > 59) return [null, "Такого времени не бывает."];

  const noDate: [null, string] = [null, "Такой даты не бывает."];
  let start: Date | null;
  if (g.day) {
    const current = mskFields(now);
    let year = g.year ? parseDigits(g.year)! : current.year;
    if (year < 100) year += 2000;
    const month = parseDigits(g.month!)!;
    const day = parseDigits(g.day)!;
    start = mskDate(year, month, day, hour, minute);
    if (start === null) return noDate;
    if (!g.year && start.getTime() < now.getTime() - DAY_MS) {
      start = mskDate(year + 1, month, day, hour, minute); // «02.01» в конце декабря — следующий год
      if (start === null) return noDate;
    }
  } else {
    const current = mskFields(now);
    start = mskDate(current.year, current.month, current.day, hour, minute)!;
    if (start.getTime() <= now.getTime()) start = new Date(start.getTime() + DAY_MS);
  }

  if (start.getTime() <= now.getTime()) return [null, "Это время уже прошло."];
  if (start.getTime() - now.getTime() > MAX_AHEAD_MS) {
    return [null, "Анонс можно сделать не больше чем на 30 дней вперёд."];
  }
  return [start, null];
}
