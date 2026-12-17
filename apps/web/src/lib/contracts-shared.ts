/** Вкладка «Контракты» панели бота: общее для сервера и браузера. */

/** Разделы вкладок панели бота (`?view=`): первая — настройки вкладки. */
export const TAB_VIEWS: Record<string, readonly { key: string; title: string }[]> = {
  contracts: [
    { key: "settings", title: "Настройки" },
    { key: "catalog", title: "Каталог" },
    { key: "reports", title: "Отчёты" },
    { key: "payouts", title: "Выплаты" },
    { key: "stats", title: "Статистика" },
    { key: "cleanup", title: "Очистка" },
  ],
  moderation: [
    { key: "settings", title: "Настройки" },
    { key: "stats", title: "Статистика выговоров" },
  ],
  fun: [
    { key: "settings", title: "Настройки" },
    { key: "games", title: "Игры" },
    { key: "events", title: "Анонсы" },
    { key: "scoin", title: "SCoin" },
  ],
  rating: [
    { key: "settings", title: "Настройки" },
    { key: "stats", title: "Статистика и операции" },
  ],
};

export function tabView(tab: string, v: unknown): string | null {
  const views = TAB_VIEWS[tab];
  if (!views) return null;
  return views.some((x) => x.key === v) ? (v as string) : "settings";
}

export const REPORT_STATUSES = {
  PENDING: "На проверке",
  APPROVED: "Одобрен",
  REJECTED: "Отклонён",
} as const;

export type ReportStatus = keyof typeof REPORT_STATUSES;
