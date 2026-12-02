/**
 * Заявки в семью без Discord: КД после отказа (utils/verify_cooldown.py) и статистика рекрутёров для
 * /rct_stats (utils/recruit_stats.py). Решение по заявке засчитывается тому, кто его принял:
 * принятая — accepted_by, отклонённая — rejected_by.
 */
import { compareIds, pyStrip } from "./validators";
import { mskIsoformat, parseIso } from "./format";

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 86_400_000;

export const MAX_COOLDOWN_MINUTES = 525_600; // год

/** КД в минутах из настройки: только целое больше нуля, иначе 0. */
export function cooldownMinutes(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

/** Когда закончится КД после отказа в rejectedAt (ISO), или null, если КД нет. */
export function cooldownEnd(rejectedAt: string | null | undefined, minutes: number): Date | null {
  if (!rejectedAt || minutes <= 0) return null;
  const start = parseIso(rejectedAt);
  return start === null ? null : new Date(start.getTime() + minutes * 60_000);
}

/** Сколько минут (с округлением вверх) осталось до новой заявки; 0 — подавать можно. */
export function cooldownLeft(end: Date | null, now: Date = new Date()): number {
  if (end === null) return 0;
  const seconds = Math.trunc((end.getTime() - now.getTime()) / 1000);
  return Math.max(0, -Math.floor(-seconds / 60));
}

/** «1 д 2 ч 5 мин» для подписи КД и оставшегося времени. */
export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return "без КД";
  const days = Math.floor(minutes / 1440);
  const rest = minutes % 1440;
  const hours = Math.floor(rest / 60);
  const mins = rest % 60;
  return [days ? `${days} д` : "", hours ? `${hours} ч` : "", mins ? `${mins} мин` : ""]
    .filter(Boolean)
    .join(" ");
}

export const PERIODS: Record<string, string> = {
  "Всё время": "all",
  "7 дней": "7",
  "30 дней": "30",
  "90 дней": "90",
};

// datetime.strptime(raw, "%d.%m.%Y"): регулярки _strptime (цифры только ASCII, день может быть « 1»).
const DATE_RE = /^(3[01]|[12][0-9]|0[1-9]|[1-9]| [1-9])\.(1[0-2]|0[1-9]|[1-9])\.([0-9]{4})$/;

/** Полночь даты ДД.ММ.ГГГГ по Москве или null. */
export function parseDate(raw: string): Date | null {
  const match = DATE_RE.exec(pyStrip(raw));
  if (!match) return null;
  const day = Number(match[1]!.trim());
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1) return null;
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  if (utc.getUTCMonth() !== month - 1) return null;
  return new Date(utc.getTime() - MSK_OFFSET_MS);
}

/** ДД.ММ.ГГГГ по Москве. */
function formatDate(date: Date): string {
  const msk = new Date(date.getTime() + MSK_OFFSET_MS);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(msk.getUTCDate())}.${pad(msk.getUTCMonth() + 1)}.${pad(msk.getUTCFullYear(), 4)}`;
}

export interface Period {
  since: Date | null;
  until: Date | null;
  label: string;
  error: string | null;
}

/** Период для статистики. Даты «с»/«по» важнее готового периода; «по» включительно. */
export function parsePeriod(
  period: string,
  sinceRaw: string | null,
  untilRaw: string | null,
  now: Date = new Date(),
): Period {
  const fail = (error: string): Period => ({ since: null, until: null, label: "", error });
  let since: Date | null = null;
  let until: Date | null = null;
  if (sinceRaw) {
    since = parseDate(sinceRaw);
    if (since === null) return fail("Дата «с» — в формате ДД.ММ.ГГГГ, например 01.11.2026.");
  }
  if (untilRaw) {
    until = parseDate(untilRaw);
    if (until === null) return fail("Дата «по» — в формате ДД.ММ.ГГГГ, например 30.11.2026.");
    until = new Date(until.getTime() + DAY_MS);
  }
  if (since && until && since.getTime() >= until.getTime()) return fail("Дата «с» позже даты «по».");
  if (since || until) {
    const start = since ? `с ${formatDate(since)}` : "";
    const end = until ? `по ${formatDate(new Date(until.getTime() - DAY_MS))}` : "";
    return { since, until, label: [start, end].filter(Boolean).join(" "), error: null };
  }
  if (period !== "all") {
    const days = Number.parseInt(period, 10);
    return {
      since: new Date(now.getTime() - days * DAY_MS),
      until: null,
      label: `за ${days} дней`,
      error: null,
    };
  }
  return { since: null, until: null, label: "за всё время", error: null };
}

/** Граница периода для запроса: isoformat() по Москве. */
export const periodIso = (date: Date | null) => (date ? mskIsoformat(date) : null);

export interface Decision {
  discordId: string;
  status: string;
  acceptedBy: string | null;
  rejectedBy: string | null;
  rejectReason: string | null;
  updatedAt: string;
}

export function decisionStaff(row: Pick<Decision, "status" | "acceptedBy" | "rejectedBy">): string | null {
  const staff = row.status === "accepted" ? row.acceptedBy : row.rejectedBy;
  return staff || null;
}

export interface RecruiterStat {
  userId: string;
  accepted: number;
  rejected: number;
}

/** По каждому рекрутёру: принято, отказано. Сортировка по числу решений, затем по принятым. */
export function summarize(rows: Pick<Decision, "status" | "acceptedBy" | "rejectedBy">[]): RecruiterStat[] {
  const stats = new Map<string, RecruiterStat>();
  for (const row of rows) {
    const staff = decisionStaff(row);
    if (staff === null) continue;
    const stat = stats.get(staff) ?? { userId: staff, accepted: 0, rejected: 0 };
    if (row.status === "accepted") stat.accepted++;
    else stat.rejected++;
    stats.set(staff, stat);
  }
  return [...stats.values()].sort(
    (a, b) =>
      b.accepted + b.rejected - (a.accepted + a.rejected) ||
      b.accepted - a.accepted ||
      compareIds(a.userId, b.userId),
  );
}

/** Причины отказов по частоте (без учёта регистра); одинаковые причины складываются. */
export function reasonCounts(rows: Pick<Decision, "status" | "rejectReason">[]): [string, number][] {
  const counter = new Map<string, number>();
  const original = new Map<string, string>();
  for (const row of rows) {
    if (row.status !== "rejected") continue;
    const reason = pyStrip(row.rejectReason ?? "") || "без причины";
    const key = reason.toLowerCase();
    counter.set(key, (counter.get(key) ?? 0) + 1);
    if (!original.has(key)) original.set(key, reason);
  }
  // Counter.most_common: по убыванию, при равенстве — в порядке первого появления (сортировка устойчивая).
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => [original.get(key)!, count]);
}
