/**
 * Сроки повышения (№78, решено 2026-12-08): общие для всех крайние сроки — за сколько дней с ранга обязан
 * повыситься; и одно повышение в календарные сутки МСК. Просрочку сайт только показывает: взыскание выдаёт
 * человек.
 */
import { mskDayStart } from "./calendar";

/** Набор хранится как нормативы (`ems_norms`) под этим ключом. */
export const PROMOTION_TERMS_SCOPE = "TERMS";

/** Со скольких рангов есть срок: 1→2 … 8→9. */
export const PROMOTION_TERM_RANKS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export const PROMOTION_TERM_MAX = 365;

export interface PromotionTerms {
  /** [0] — дней на 1→2, [1] — на 2→3…; null — срока нет. */
  days: (number | null)[];
}

export const DEFAULT_PROMOTION_TERMS: PromotionTerms = { days: [1, 2, 3, 4, 6, 8, 10, 13] };

/** Сроки из редактора. Строка — текст ошибки. */
export function checkPromotionTerms(raw: unknown): PromotionTerms | string {
  const list = typeof raw === "object" && raw !== null ? (raw as { days?: unknown }).days : null;
  if (!Array.isArray(list)) return "Сроки не прочитаны.";
  const days: (number | null)[] = [];
  for (const [i, rank] of PROMOTION_TERM_RANKS.entries()) {
    const v: unknown = list[i] ?? null;
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > PROMOTION_TERM_MAX))
      return `${rank} → ${rank + 1}: целое число дней от 1 до ${PROMOTION_TERM_MAX}.`;
    days.push(v as number | null);
  }
  return { days };
}

export function parsePromotionTerms(json: string | null | undefined): PromotionTerms {
  try {
    const t = json ? checkPromotionTerms(JSON.parse(json)) : "";
    if (typeof t !== "string") return t;
  } catch {
    // Испорченные — по умолчанию.
  }
  return structuredClone(DEFAULT_PROMOTION_TERMS);
}

const DAY_MS = 24 * 3_600_000;

/**
 * До какого момента повыситься: 23:59 МСК последнего дня срока (день получения ранга не считается).
 * null — срока нет.
 */
export function promotionDue(rank: number, since: Date, terms: PromotionTerms): Date | null {
  const days = terms.days[rank - 1] ?? null;
  return days === null ? null : new Date(mskDayStart(since).getTime() + (days + 1) * DAY_MS - 60_000);
}

/** Сегодня (сутки МСК) человека уже повышали: следующее повышение — после 00:00. */
export const promotedToday = (
  history: readonly { rankFrom: number | null; rankTo: number; at: Date }[],
  now: Date,
): boolean => history.some((h) => h.rankFrom !== null && h.rankTo > h.rankFrom && h.at >= mskDayStart(now));
