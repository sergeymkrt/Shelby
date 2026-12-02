/** Часовые пояса по IANA-имени (zoneinfo в Python) через Intl. */

const MSK = "Europe/Moscow";
const MSK_OFFSET_MS = 3 * 3600 * 1000;

/** Есть ли такой пояс (ZoneInfo(name) не бросает). */
export function isValidZone(name: string): boolean {
  if (!name || name.startsWith("/") || name.includes("..")) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** Пояс по имени; битое имя — московское время, как в остальном боте. */
export function zone(name: string): string {
  return isValidZone(name) ? name : MSK;
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Местное время момента в поясе tz. */
export function localParts(date: Date, tz: string): LocalParts {
  if (tz === MSK) {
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
  let format = formatters.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, format);
  }
  const parts = Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Смещение пояса tz от UTC в момент date, мс. */
function offsetAt(date: Date, tz: string): number {
  const p = localParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Момент для местного времени в поясе tz (datetime(..., tzinfo=ZoneInfo(tz))). */
export function zonedTime(tz: string, year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  utc.setUTCHours(hour, minute, 0, 0);
  const wall = utc.getTime();
  const first = wall - offsetAt(new Date(wall), tz);
  const second = wall - offsetAt(new Date(first), tz);
  return new Date(second);
}
