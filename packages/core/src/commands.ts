/**
 * Команды на веб-панели (ТЗ веб-панели, раздел 8): реестр, правила (включение, каналы, задержка, ответ).
 *
 * Реестр (`command_registry`) пишет бот при старте: сайт не знает кода команд. Правила — `command_rules`
 * `{"баллы выдать": {"enabled", "channels", "cooldown_sec", "reply": {"title", "text", "color"}}}`;
 * роли — прежний `command_access` (`/настройки` → «Доступ к командам»). Права самих команд не меняются.
 */

export interface CommandOptionInfo {
  name: string;
  description: string;
  required: boolean;
}

export interface CommandInfo {
  /** Полное имя: «баллы выдать». */
  name: string;
  description: string;
  /** Модуль бота: категория в реестре. */
  module: string;
  options: CommandOptionInfo[];
}

/** Команды, которые нельзя выключить, закрыть каналом или задержкой: без них не вернуть доступ. */
export const LOCKED_COMMANDS: ReadonlySet<string> = new Set([
  "настройки",
  "бэкап",
  "правила-загрузить",
  "бот",
]);

/** Подписи модулей для фильтра «Категория». */
export const COMMAND_MODULE_LABELS: Readonly<Record<string, string>> = {
  core: "Служебные",
  settings: "Настройки",
  rules: "Правила",
  verification: "Заявки",
  profiles: "Личные дела",
  nicknames: "Ники",
  points: "Баллы",
  moderation: "Модерация",
  audit: "Аудит",
  news: "Новости",
  tempvoice: "Голосовые каналы",
  contracts: "Контракты",
  blacklist: "Чёрный список",
  suggestions: "Предложения",
  changerequests: "Смена ника и фракции",
  reactionroles: "Роли за реакцию",
  games: "Игры",
  tasks: "Задачи",
  bphelp: "Помощь с БП",
  transport: "Транспорт",
  birthdays: "Дни рождения",
  backup: "Бэкап",
  say: "От лица бота",
  roster: "Состав",
  casefiles: "Личные дела",
  panels: "Панели",
  promotions: "Повышение",
};

export function parseCommandRegistry(raw: unknown): CommandInfo[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): CommandInfo[] => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    if (typeof o.name !== "string") return [];
    return [
      {
        name: o.name,
        description: typeof o.description === "string" ? o.description : "",
        module: typeof o.module === "string" ? o.module : "",
        options: (Array.isArray(o.options) ? o.options : []).flatMap((p): CommandOptionInfo[] => {
          if (!p || typeof p !== "object") return [];
          const q = p as Record<string, unknown>;
          return typeof q.name === "string"
            ? [{ name: q.name, description: String(q.description ?? ""), required: q.required === true }]
            : [];
        }),
      },
    ];
  });
}

export interface CommandReply {
  title: string;
  text: string;
  color: number | null;
}

export interface CommandRule {
  enabled: boolean;
  channels: string[];
  cooldown_sec: number;
  reply: CommandReply | null;
}

export const DEFAULT_COMMAND_REPLY: CommandReply = {
  title: "Команда недоступна",
  text: "{reason}",
  color: null,
};
export const COMMAND_REPLY_VARS: Readonly<Record<string, string>> = {
  command: "имя команды",
  reason: "почему нельзя (выключена, не тот канал, подождать)",
  user: "упоминание вызвавшего",
};
export const MAX_COOLDOWN_SEC = 86_400;

const ids = (v: unknown): string[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .map((x) => (typeof x === "bigint" ? x.toString() : String(x)))
            .filter((x) => /^\d{15,20}$/.test(x)),
        ),
      ]
    : [];

export function commandRule(raw: unknown, name: string): CommandRule {
  const all = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const r = all[name] && typeof all[name] === "object" ? (all[name] as Record<string, unknown>) : {};
  const reply = r.reply && typeof r.reply === "object" ? (r.reply as Record<string, unknown>) : null;
  return {
    enabled: r.enabled !== false,
    channels: ids(r.channels),
    cooldown_sec: typeof r.cooldown_sec === "number" && Number.isInteger(r.cooldown_sec) ? r.cooldown_sec : 0,
    reply: reply
      ? {
          title:
            typeof reply.title === "string" && reply.title.trim() ? reply.title : DEFAULT_COMMAND_REPLY.title,
          text: typeof reply.text === "string" && reply.text.trim() ? reply.text : DEFAULT_COMMAND_REPLY.text,
          color: typeof reply.color === "number" ? reply.color : null,
        }
      : null,
  };
}

/** Правило — в значение настройки; правило по умолчанию — null (удалить). */
export function ruleValue(rule: CommandRule): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  if (!rule.enabled) out.enabled = false;
  if (rule.channels.length) out.channels = rule.channels.map((id) => BigInt(id));
  if (rule.cooldown_sec) out.cooldown_sec = rule.cooldown_sec;
  if (rule.reply)
    out.reply = {
      title: rule.reply.title,
      text: rule.reply.text,
      ...(rule.reply.color !== null ? { color: rule.reply.color } : {}),
    };
  return Object.keys(out).length ? out : null;
}

/** Проверить правило с сайта. */
export function checkCommandRule(
  name: string,
  input: { enabled: unknown; channels: unknown; cooldown_sec: unknown; reply: unknown },
): { value: CommandRule } | { error: string } {
  const locked = LOCKED_COMMANDS.has(name.split(" ")[0]!);
  const enabled = input.enabled !== false;
  const channels = ids(input.channels);
  const cooldown = Number(input.cooldown_sec ?? 0);
  if (!Number.isInteger(cooldown) || cooldown < 0 || cooldown > MAX_COOLDOWN_SEC)
    return { error: `Задержка: целое число секунд от 0 до ${MAX_COOLDOWN_SEC}.` };
  if (locked && (!enabled || channels.length || cooldown))
    return { error: `/${name} нельзя выключить или ограничить: без неё не вернуть доступ.` };
  let reply: CommandReply | null = null;
  if (input.reply && typeof input.reply === "object") {
    const r = input.reply as Record<string, unknown>;
    const title = typeof r.title === "string" ? r.title.trim().replace(/\n+/g, " ") : "";
    const text = typeof r.text === "string" ? r.text.replace(/\r\n/g, "\n").trim() : "";
    if (!title || !text) return { error: "Ответ: заголовок и текст не могут быть пустыми." };
    if ([...title].length > 256 || [...text].length > 2000)
      return { error: "Ответ: заголовок до 256 символов, текст до 2000." };
    const bad = [...`${title} ${text}`.matchAll(/\{([a-z_]+)\}/g)]
      .map((m) => m[1]!)
      .filter((v) => !(v in COMMAND_REPLY_VARS));
    if (bad.length)
      return { error: `Ответ: нет переменных ${[...new Set(bad)].map((v) => `{${v}}`).join(", ")}.` };
    const color = typeof r.color === "string" && r.color ? r.color : "";
    if (color && !/^#[0-9a-f]{6}$/i.test(color)) return { error: "Ответ: цвет в формате #RRGGBB." };
    reply = { title, text, color: color ? parseInt(color.slice(1), 16) : null };
  }
  return { value: { enabled, channels, cooldown_sec: cooldown, reply } };
}

export function renderCommandReply(text: string, vars: Readonly<Record<string, string>>): string {
  return text.replace(/\{([a-z_]+)\}/g, (m, k: string) => vars[k] ?? m);
}
