/** Периоды статистики панели бота: общее для сервера и браузера. */

/** Периоды статистики. По умолчанию — 7 дней (ТЗ 16.6). */
export const PERIODS = [
  { key: "7", title: "7 дней", days: 7 },
  { key: "30", title: "30 дней", days: 30 },
  { key: "90", title: "90 дней", days: 90 },
  { key: "all", title: "Всё время", days: null },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export function parsePeriod(raw: string | undefined): {
  key: PeriodKey;
  title: string;
  period: { since: Date | null; until: Date | null };
} {
  const p = PERIODS.find((x) => x.key === raw) ?? PERIODS[0];
  const since = p.days === null ? null : new Date(Date.now() - p.days * 86_400_000);
  return { key: p.key, title: p.title, period: { since, until: null } };
}
