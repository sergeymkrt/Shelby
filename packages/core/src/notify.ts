/**
 * Оповещения (ТЗ веб-панели, раздел 7): шаблоны эмбедов для ЛС и канала руководства.
 *
 * Хранятся в `notify_templates` как `{вид: {enabled, title, text, color}}`; чего нет — берётся по умолчанию,
 * а умолчания повторяют прежнее поведение бота (выговор и бан — в ЛС, кик и мут — без ЛС). У приветствия
 * включение и текст — прежние ключи `welcome_dm_enabled` и `welcome_dm_text` (их правит и `/настройки`),
 * в шаблоне — только заголовок и цвет.
 */
import { BOT_NAME, COLORS, DEFAULT_WELCOME_DM } from "./config";

export const NOTIFY_KINDS = ["welcome", "leave", "ban", "kick", "mute", "warn"] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];
export const isNotifyKind = (v: unknown): v is NotifyKind =>
  typeof v === "string" && (NOTIFY_KINDS as readonly string[]).includes(v);

export const NOTIFY_VARS: Readonly<Record<string, string>> = {
  user: "упоминание участника",
  username: "имя пользователя Discord",
  id: "Discord ID",
  server: "название сервера",
  channel: "канал верификации",
  reason: "причина",
  moderator: "модератор",
  duration: "длительность или срок",
};

export interface NotifyTemplate {
  enabled: boolean;
  title: string;
  text: string;
  /** `null` — цвет по умолчанию для вида. */
  color: number | null;
}

export interface NotifySpec {
  kind: NotifyKind;
  label: string;
  recipient: string;
  vars: readonly string[];
  /** Цвет, если свой не задан. `null` — цвет системных сообщений. */
  baseColor: number | null;
  defaults: NotifyTemplate;
  /** Только заголовок и цвет: включение и текст — в других настройках (приветствие). */
  titleOnly?: boolean;
}

export const NOTIFY_SPECS: Readonly<Record<NotifyKind, NotifySpec>> = {
  welcome: {
    kind: "welcome",
    label: "Приветствие нового участника",
    recipient: "ЛС участнику",
    vars: ["user", "username", "server", "channel"],
    baseColor: null,
    titleOnly: true,
    defaults: { enabled: true, title: "Добро пожаловать на {server}", text: DEFAULT_WELCOME_DM, color: null },
  },
  leave: {
    kind: "leave",
    label: "Уход участника",
    recipient: "Канал уведомлений руководства",
    vars: ["user", "username", "id", "server", "reason", "moderator"],
    baseColor: COLORS.warning,
    defaults: {
      enabled: true,
      title: "📤 Участник покинул семью",
      text: "{user} (`{id}`, {username})\n{reason}",
      color: null,
    },
  },
  ban: {
    kind: "ban",
    label: "Бан через команду",
    recipient: "ЛС участнику",
    vars: ["user", "username", "server", "reason", "moderator"],
    baseColor: COLORS.error,
    defaults: { enabled: true, title: `Вы забанены в семье ${BOT_NAME}`, text: "{reason}", color: null },
  },
  kick: {
    kind: "kick",
    label: "Кик через команду",
    recipient: "ЛС участнику",
    vars: ["user", "username", "server", "reason", "moderator"],
    baseColor: COLORS.error,
    defaults: {
      enabled: false,
      title: `Вас исключили из семьи ${BOT_NAME}`,
      text: "Причина: {reason}\nМодератор: {moderator}",
      color: null,
    },
  },
  mute: {
    kind: "mute",
    label: "Мьют",
    recipient: "ЛС участнику",
    vars: ["user", "username", "server", "reason", "moderator", "duration"],
    baseColor: COLORS.warning,
    defaults: {
      enabled: false,
      title: "Вам выдан мут на сервере {server}",
      text: "Длительность: {duration}\nПричина: {reason}\nМодератор: {moderator}",
      color: null,
    },
  },
  warn: {
    kind: "warn",
    label: "Выговор",
    recipient: "ЛС участнику",
    vars: ["user", "username", "server", "reason", "moderator", "duration"],
    baseColor: COLORS.warning,
    defaults: { enabled: true, title: `Выдан выговор в семье ${BOT_NAME}`, text: "{reason}", color: null },
  },
};

export const NOTIFY_TITLE_MAX = 256;
export const NOTIFY_TEXT_MAX = 4000;

const isColor = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 0xffffff;

/** Шаблон вида из значения `notify_templates`: сохранённое поверх умолчаний. */
export function notifyTemplate(kind: NotifyKind, setting: unknown): NotifyTemplate {
  const d = NOTIFY_SPECS[kind].defaults;
  const all = setting && typeof setting === "object" && !Array.isArray(setting) ? setting : {};
  const raw = (all as Record<string, unknown>)[kind];
  const x = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof x.enabled === "boolean" ? x.enabled : d.enabled,
    title: typeof x.title === "string" && x.title.trim() ? x.title : d.title,
    text: typeof x.text === "string" && x.text.trim() ? x.text : d.text,
    color: isColor(x.color) ? x.color : d.color,
  };
}

/** Подставить переменные вида; неизвестные `{…}` остаются как есть. */
export function renderNotify(kind: NotifyKind, text: string, vars: Readonly<Record<string, string>>): string {
  let out = text;
  for (const name of NOTIFY_SPECS[kind].vars) {
    const value = vars[name];
    if (value !== undefined) out = out.replaceAll(`{${name}}`, () => value);
  }
  return out;
}

/** Переменные в тексте, которых нет у вида: `{static}` в бане и т. п. */
export function unknownNotifyVars(kind: NotifyKind, text: string): string[] {
  const allowed = new Set(NOTIFY_SPECS[kind].vars);
  return [...new Set([...text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!))].filter((v) => !allowed.has(v));
}

/** Пример значений переменных для предпросмотра на сайте. */
export const NOTIFY_SAMPLE: Readonly<Record<string, string>> = {
  user: "@Atario Shelby",
  username: "atario",
  id: "301234567890123456",
  server: BOT_NAME,
  channel: "#верификация",
  reason: "Нарушение устава",
  moderator: "@Модератор",
  duration: "1 ч",
};
