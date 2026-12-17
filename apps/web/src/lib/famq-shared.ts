/** Общее для страниц семьи (Е2–Е6) без доступа к базе. */

export const REPORT_STATUS_TITLE: Record<string, string> = {
  PENDING: "На проверке",
  APPROVED: "Одобрен",
  REJECTED: "Отклонён",
};

/** Периоды рейтинга по контрактам. */
export const RATING_PERIODS = [
  { key: "7", title: "7 дней", days: 7 },
  { key: "30", title: "30 дней", days: 30 },
  { key: "all", title: "Всё время", days: null },
] as const;
export const ratingPeriod = (v: string | undefined) =>
  RATING_PERIODS.find((p) => p.key === v) ?? RATING_PERIODS[1];
