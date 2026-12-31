/**
 * Состояние бота семьи для сайта (вкладка «Обслуживание»): бот раз в минуту пишет снимок в `bot_status`,
 * сайт показывает его и считает бота недоступным, если снимок старше BOT_STATUS_STALE_MS.
 */

export interface BotStatusLoop {
  label: string;
  running: boolean;
  next: string | null;
}

export interface BotStatus {
  /** Когда записан снимок (ISO UTC). */
  at: string;
  startedAt: string | null;
  /** Задержка шлюза Discord, мс; null — нет соединения. */
  ping: number | null;
  version: string | null;
  node: string;
  schema: string | null;
  modules: { loaded: number; failed: string[] };
  commands: number;
  loops: BotStatusLoop[];
  memoryMb: number;
  storage: boolean;
  guild: { name: string; members: number } | null;
}

/** Снимок старше двух минут с запасом — бот не отвечает. */
export const BOT_STATUS_STALE_MS = 3 * 60_000;

export function parseBotStatus(raw: unknown): BotStatus | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>;
  if (typeof x.at !== "string" || Number.isNaN(Date.parse(x.at))) return null;
  const modules = (x.modules && typeof x.modules === "object" ? x.modules : {}) as Record<string, unknown>;
  return {
    at: x.at,
    startedAt: typeof x.startedAt === "string" ? x.startedAt : null,
    ping: typeof x.ping === "number" ? x.ping : null,
    version: typeof x.version === "string" ? x.version : null,
    node: typeof x.node === "string" ? x.node : "",
    schema: typeof x.schema === "string" ? x.schema : null,
    modules: {
      loaded: typeof modules.loaded === "number" ? modules.loaded : 0,
      failed: Array.isArray(modules.failed) ? modules.failed.map(String) : [],
    },
    commands: typeof x.commands === "number" ? x.commands : 0,
    loops: Array.isArray(x.loops)
      ? x.loops.flatMap((l): BotStatusLoop[] => {
          const y = l && typeof l === "object" ? (l as Record<string, unknown>) : {};
          return typeof y.label === "string"
            ? [
                {
                  label: y.label,
                  running: y.running === true,
                  next: typeof y.next === "string" ? y.next : null,
                },
              ]
            : [];
        })
      : [],
    memoryMb: typeof x.memoryMb === "number" ? x.memoryMb : 0,
    storage: x.storage === true,
    guild:
      x.guild && typeof x.guild === "object"
        ? {
            name: String((x.guild as Record<string, unknown>).name ?? ""),
            members: Number((x.guild as Record<string, unknown>).members ?? 0),
          }
        : null,
  };
}

export const isBotOnline = (s: BotStatus | null, now = new Date()) =>
  s !== null && now.getTime() - Date.parse(s.at) < BOT_STATUS_STALE_MS;

/** Служебные ключи, которые меняет только бот: на сайте — только для диагностики (ТЗ 15.13). */
export const SERVICE_KEYS: readonly [key: string, label: string][] = [
  ["bot_status", "Состояние бота (снимок раз в минуту)"],
  ["backup_status", "Последний бэкап"],
  ["backup_last_date", "Дата последнего планового бэкапа"],
  ["birthday_last_date", "Дата последних поздравлений"],
  ["birthday_used", "Поздравления: какие пожелания и гифки уже были"],
  ["panel_messages", "Места кнопочных панелей и правил"],
  ["rating_message_ids", "Сообщения рейтинга баллов"],
  ["contract_reminders_sent", "Напоминания о контрактах: проверено до"],
  ["scoin_accruals_sent", "Начисления SCoin: последние дни"],
  ["command_registry", "Реестр команд"],
];
