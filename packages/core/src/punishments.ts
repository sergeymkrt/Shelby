/** Выговоры: срок, его текст и строки списка (utils/punishments.py старого бота), без Discord. */
import { discordTimestamp } from "./format";
import { charLength, parseDigits, pyStrip, sliceChars } from "./validators";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const MAX_WARN_DURATION_MS = 365 * DAY;
export const MAX_LIST_CHARS = 3900;

const UNITS: [number, string[]][] = [
  [SECOND, ["с", "сек", "секунда", "секунды", "секунд", "s", "sec"]],
  [MINUTE, ["м", "мин", "минута", "минуты", "минут", "m", "min"]],
  [HOUR, ["ч", "час", "часа", "часов", "h"]],
  [DAY, ["д", "дн", "день", "дня", "дней", "d"]],
  [7 * DAY, ["н", "нед", "неделя", "недели", "недель", "w"]],
];
const UNIT_BY_WORD = new Map(UNITS.flatMap(([ms, words]) => words.map((w) => [w, ms] as const)));
const PART = /(\p{Nd}+)\s*([a-zа-яё]+)\.?/gu;

/**
 * Срок выговора: «1 сек», «2 мин», «3 ч», «4 д», «5 н» и сочетания («1д 12ч»). До 365 дней.
 * Миллисекунды или null — не разобрано или вне диапазона.
 */
export function parseWarnDuration(text: string | null | undefined): number | null {
  const raw = pyStrip(String(text ?? ""))
    .toLowerCase()
    .replaceAll(",", " ");
  if (!raw || pyStrip(raw.replace(PART, ""))) return null;
  let total = 0;
  for (const match of raw.matchAll(PART)) {
    const unit = UNIT_BY_WORD.get(match[2]!);
    if (unit === undefined) return null;
    total += parseDigits(match[1]!)! * unit;
    if (total > MAX_WARN_DURATION_MS) return null;
  }
  return total > 0 ? total : null;
}

/** «2 д 3 ч», «45 мин», «10 сек». */
export function formatWarnDuration(ms: number): string {
  let seconds = Math.floor(ms / 1000);
  const parts: string[] = [];
  for (const [size, label] of [
    [86400, "д"],
    [3600, "ч"],
    [60, "мин"],
    [1, "сек"],
  ] as const) {
    const amount = Math.floor(seconds / size);
    seconds %= size;
    if (amount) parts.push(`${amount} ${label}`);
  }
  return parts.join(" ") || "0 сек";
}

/** str(timedelta) из Python: «0:10:00», «1 day, 0:00:00», «7 days, 2:03:04». */
export function timedeltaStr(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const rest = totalSeconds % 86400;
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${Math.floor(rest / 3600)}:${pad(Math.floor((rest % 3600) / 60))}:${pad(rest % 60)}`;
  return days ? `${days} day${Math.abs(days) === 1 ? "" : "s"}, ${clock}` : clock;
}

/** Момент «сейчас + delta» как isoformat(timespec="seconds") по Москве: «2026-12-02T15:00:00+03:00». */
export function mskIsoSeconds(date: Date = new Date()): string {
  return `${new Date(date.getTime() + 3 * HOUR).toISOString().slice(0, 19)}+03:00`;
}

export interface WarningLike {
  id: number;
  userId: string;
  authorId: string;
  reason: string;
  expiresAt: string | null;
  evidence: string | null;
}

/** «до 25.11 18:00 (через 3 дня)» или «бессрочно». */
export function warningEnds(warning: Pick<WarningLike, "expiresAt">): string {
  if (!warning.expiresAt) return "бессрочно";
  return `до ${discordTimestamp(warning.expiresAt, "f")} (${discordTimestamp(warning.expiresAt, "R")})`;
}

const cut150 = (text: string) => (charLength(text) <= 150 ? text : `${sliceChars(text, 149)}…`);

export function warningLine(warning: WarningLike): string {
  let line =
    `**#${warning.id}** <@${warning.userId}> · выдал <@${warning.authorId}>\n` +
    `└ ⏳ ${warningEnds(warning)}\n└ ${cut150(warning.reason)}`;
  if (warning.evidence) line += `\n└ 📎 ${cut150(warning.evidence)}`;
  return line;
}

/** Тексты страниц списка выговоров: каждая не длиннее MAX_LIST_CHARS. */
export function warningPages(rows: WarningLike[]): string[] {
  const pages: string[] = [];
  let current = "";
  for (const warning of rows) {
    const line = warningLine(warning);
    if (current && charLength(current) + charLength(line) + 2 > MAX_LIST_CHARS) {
      pages.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${line}` : line;
  }
  pages.push(current || "Активных выговоров нет.");
  return pages;
}

export interface RatingLike {
  discordId: string;
  inGameNick: string | null;
  static: string | null;
  points: number | null;
}

const MEDALS = ["🥇", "🥈", "🥉"];

/** Рейтинг баллов для канала: «🥇 @участник — Ник (Static) — 120», страницы по MAX_LIST_CHARS. */
export function ratingPages(rows: readonly RatingLike[]): string[] {
  const pages: string[] = [];
  let current = "";
  rows.forEach((row, i) => {
    const place = MEDALS[i] ?? `**${i + 1}.**`;
    const who = [row.inGameNick, row.static ? `(${row.static})` : null].filter(Boolean).join(" ");
    const line = `${place} <@${row.discordId}>${who ? ` — ${who}` : ""} — **${row.points ?? 0}**`;
    if (current && charLength(current) + charLength(line) + 1 > MAX_LIST_CHARS) {
      pages.push(current);
      current = "";
    }
    current = current ? `${current}\n${line}` : line;
  });
  pages.push(current || "В семье пока нет участников с личным делом.");
  return pages;
}
