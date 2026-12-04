import { EMS_DEPARTMENTS, type EmsDepartment, isEmsDepartment } from "./ems-roles";
import { EMS_RANK } from "./ranks";

/**
 * Ж4 «Нормативы» (решено 2026-12-04: настройка начинается пустой, числа впишет куратор). Набор нормативов
 * — у каждого отдела и общий; общий — это устав (срок между повышениями) и трек High Staff. Каждое
 * сохранение — новая версия; заявка помнит версию, по которой подана.
 *
 * Веса доказательств — не здесь, а в вопросах формы (вес вопроса «фото/видео»): так они версионируются
 * вместе с формой. Замена действий («1 ПМП = 1 вакцинация») — одинаковые веса у вопросов.
 * Нормативы только показываются: отчёт за невыполнение не блокируется (§В4: «если куратор не включил»).
 */

/** "" — общие нормативы и High Staff; иначе отдел. */
export type NormScope = "" | EmsDepartment;
export const NORM_SCOPES: readonly NormScope[] = ["", ...EMS_DEPARTMENTS];
export const isNormScope = (v: unknown): v is NormScope => v === "" || isEmsDepartment(v);
export const NORM_SCOPE_TITLE = (s: NormScope): string => (s === "" ? "Общие и High Staff" : s);

export const NORM_LIMITS = { points: 100_000, days: 365, note: 1000, rankNote: 300 } as const;

export interface RankNorm {
  /** Целевой ранг. */
  to: number;
  minPoints: number | null;
  /** Дней на текущем ранге, не меньше. */
  minDays: number | null;
  note: string;
}

export interface Norms {
  ranks: RankNorm[];
  /** Минимум баллов недельника; у IN недельника нет. */
  weeklyMinPoints: number | null;
  /** Только в общих: срок между повышениями по уставу, дней. */
  promotionDelayDays: number | null;
  note: string;
}

/** Целевые ранги, для которых в наборе есть строка: отдел — до 9 (IN — до 3), High Staff — до 16. */
export function normRankTargets(scope: NormScope): number[] {
  const top = scope === "" ? EMS_RANK.max : scope === "IN" ? EMS_RANK.internMax : EMS_RANK.ordinaryMax;
  return Array.from({ length: top - 1 }, (_, i) => i + 2);
}

export const hasWeekly = (scope: NormScope) => scope !== "IN";

export const emptyNorms = (scope: NormScope): Norms => ({
  ranks: normRankTargets(scope).map((to) => ({ to, minPoints: null, minDays: null, note: "" })),
  weeklyMinPoints: null,
  promotionDelayDays: null,
  note: "",
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/\r\n/g, "\n")
        .trim()
        .slice(0, max + 1)
    : "";

/** Целое число 0…max, пусто — null. Строка — ошибка. */
function count(v: unknown, max: number, label: string): number | null | string {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > max)
    return `${label}: целое число от 0 до ${max}.`;
  return n;
}

/** Нормативы из редактора. Строка — текст ошибки. */
export function checkNorms(scope: NormScope, raw: unknown): Norms | string {
  if (!isObj(raw)) return "Нормативы не прочитаны.";
  const byRank = new Map<number, Record<string, unknown>>();
  if (Array.isArray(raw.ranks)) for (const r of raw.ranks) if (isObj(r)) byRank.set(Number(r.to), r);
  const ranks: RankNorm[] = [];
  for (const to of normRankTargets(scope)) {
    const r = byRank.get(to) ?? {};
    const minPoints = count(r.minPoints, NORM_LIMITS.points, `Ранг ${to}, баллы`);
    if (typeof minPoints === "string") return minPoints;
    const minDays = count(r.minDays, NORM_LIMITS.days, `Ранг ${to}, дни`);
    if (typeof minDays === "string") return minDays;
    const note = text(r.note, NORM_LIMITS.rankNote);
    if (note.length > NORM_LIMITS.rankNote)
      return `Ранг ${to}: пояснение не длиннее ${NORM_LIMITS.rankNote} знаков.`;
    ranks.push({ to, minPoints, minDays, note });
  }
  const weekly = hasWeekly(scope) ? count(raw.weeklyMinPoints, NORM_LIMITS.points, "Недельник") : null;
  if (typeof weekly === "string") return weekly;
  const delay =
    scope === "" ? count(raw.promotionDelayDays, NORM_LIMITS.days, "Срок между повышениями") : null;
  if (typeof delay === "string") return delay;
  const note = text(raw.note, NORM_LIMITS.note);
  if (note.length > NORM_LIMITS.note) return `Пояснение не длиннее ${NORM_LIMITS.note} знаков.`;
  return { ranks, weeklyMinPoints: weekly, promotionDelayDays: delay, note };
}

/** Сохранённые нормативы; испорченные или от старой версии набора — что прочиталось, остальное пусто. */
export function parseNorms(scope: NormScope, json: string | null | undefined): Norms {
  if (!json) return emptyNorms(scope);
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return emptyNorms(scope);
  }
  const n = checkNorms(scope, raw);
  return typeof n === "string" ? emptyNorms(scope) : n;
}

export const rankNorm = (n: Norms, to: number): RankNorm | null => n.ranks.find((r) => r.to === to) ?? null;

/** Норматив пуст: ни одного числа и пояснения. */
export const isEmptyNorm = (r: RankNorm | null): boolean =>
  !r || (r.minPoints === null && r.minDays === null && !r.note);

/** Сколько полных дней прошло с даты. */
export const daysSince = (at: Date, now = new Date()): number =>
  Math.max(0, Math.floor((now.getTime() - at.getTime()) / 86_400_000));
