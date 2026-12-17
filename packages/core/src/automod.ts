/**
 * Автомодерация (ТЗ веб-панели, раздел 4): фильтры сообщений, их настройки и ступени наказаний.
 *
 * «Плохие слова» — прежний фильтр слов (`word_filter`, модуль wordfilter); остальные фильтры — в `automod`
 * как `{<фильтр>: {...}}`. Нарушение с действием «Предупреждение» добавляет предупреждение
 * (таблица `automod_strikes`), и бот выполняет ступень из `automod_ladder`. Проверки — чистые функции без
 * Discord: их используют и сайт, и тесты.
 */
import { parseWarnDuration } from "./punishments";
import { MAX_TIMEOUT_MINUTES } from "./wordfilter";

export const AUTOMOD_FILTERS = [
  "links",
  "invites",
  "scam",
  "repeat",
  "caps",
  "emoji",
  "mentions",
  "zalgo",
  "trap",
] as const;
export type AutomodFilter = (typeof AUTOMOD_FILTERS)[number];
export const isAutomodFilter = (v: unknown): v is AutomodFilter =>
  typeof v === "string" && (AUTOMOD_FILTERS as readonly string[]).includes(v);

export interface AutomodParamSpec {
  key: string;
  label: string;
  kind: "number" | "toggle" | "list" | "channels";
  min?: number;
  max?: number;
  hint?: string;
}

/** Общие действия любого фильтра. */
export interface AutomodActions {
  enabled: boolean;
  /** удалить сообщение */
  delete: boolean;
  /** предупредить автора в ЛС */
  dm: boolean;
  /** предупреждение → ступени наказаний */
  strike: boolean;
  /** тайм-аут, минуты; 0 — без */
  timeout_minutes: number;
  /** запись в журнал (лог модерации) */
  log: boolean;
  /** сообщить в канал руководства */
  alert: boolean;
  exempt_roles: string[];
  exempt_channels: string[];
}

export type AutomodConfig = AutomodActions & Record<string, unknown>;

export interface AutomodFilterSpec {
  key: AutomodFilter;
  title: string;
  description: string;
  params: readonly AutomodParamSpec[];
  defaults: Record<string, unknown>;
}

const ACTION_DEFAULTS: AutomodActions = {
  enabled: false,
  delete: true,
  dm: true,
  strike: false,
  timeout_minutes: 0,
  log: true,
  alert: false,
  exempt_roles: [],
  exempt_channels: [],
};

export const AUTOMOD_SPECS: Readonly<Record<AutomodFilter, AutomodFilterSpec>> = {
  links: {
    key: "links",
    title: "Ссылки",
    description: "Любые ссылки http(s), кроме разрешённых доменов.",
    params: [
      {
        key: "allow",
        label: "Разрешённые домены",
        kind: "list",
        hint: "По одному в строке: youtube.com, imgur.com",
      },
    ],
    defaults: { allow: [] },
  },
  invites: {
    key: "invites",
    title: "Приглашения Discord",
    description: "Ссылки discord.gg и discord.com/invite.",
    params: [],
    defaults: {},
  },
  scam: {
    key: "scam",
    title: "Скам и фишинг",
    description:
      "Поддельные домены Discord и Steam и «бесплатный Nitro» со ссылкой. Свои домены можно добавить списком.",
    params: [{ key: "domains", label: "Ещё домены", kind: "list", hint: "По одному в строке." }],
    defaults: { domains: [], delete: true, timeout_minutes: 60, alert: true },
  },
  repeat: {
    key: "repeat",
    title: "Повторяемый текст",
    description: "Одно и то же сообщение несколько раз подряд за короткое время.",
    params: [
      { key: "count", label: "Сколько одинаковых сообщений", kind: "number", min: 2, max: 20 },
      { key: "window_sec", label: "За сколько секунд", kind: "number", min: 5, max: 3600 },
    ],
    defaults: { count: 3, window_sec: 60 },
  },
  caps: {
    key: "caps",
    title: "Caps Lock",
    description: "Сообщение, где почти все буквы заглавные.",
    params: [
      { key: "min_letters", label: "Проверять от букв", kind: "number", min: 1, max: 500 },
      { key: "percent", label: "Заглавных, %", kind: "number", min: 50, max: 100 },
    ],
    defaults: { min_letters: 10, percent: 70 },
  },
  emoji: {
    key: "emoji",
    title: "Эмодзи",
    description: "Слишком много эмодзи в одном сообщении (обычные и серверные).",
    params: [{ key: "max", label: "Не больше эмодзи", kind: "number", min: 1, max: 200 }],
    defaults: { max: 10 },
  },
  mentions: {
    key: "mentions",
    title: "Упоминания",
    description: "Слишком много упоминаний людей и ролей; @everyone и @here без права их ставить.",
    params: [{ key: "max", label: "Не больше упоминаний", kind: "number", min: 1, max: 100 }],
    defaults: { max: 5 },
  },
  zalgo: {
    key: "zalgo",
    title: "Zalgo",
    description: "«Кривой» текст из наложенных символов.",
    params: [{ key: "max_marks", label: "Наложенных символов подряд", kind: "number", min: 1, max: 50 }],
    defaults: { max_marks: 3 },
  },
  trap: {
    key: "trap",
    title: "Ловушка",
    description:
      "Канал-приманка для ботов-спамеров: любое сообщение там — нарушение. Людям канал лучше не показывать.",
    params: [{ key: "channels", label: "Каналы-ловушки", kind: "channels" }],
    defaults: { channels: [], delete: true, dm: false, timeout_minutes: 1440, alert: true },
  },
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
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
const strs = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim())
    : [];
const int = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) ? v : d);

/** Настройки фильтра: сохранённое поверх умолчаний фильтра и общих действий. */
export function automodConfig(filter: AutomodFilter, setting: unknown): AutomodConfig {
  const spec = AUTOMOD_SPECS[filter];
  const all = isObj(setting) ? setting : {};
  const raw = isObj(all[filter]) ? all[filter] : {};
  const base: Record<string, unknown> = { ...ACTION_DEFAULTS, ...spec.defaults };
  const out: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(base)) {
    const v = raw[k];
    if (typeof d === "boolean") out[k] = typeof v === "boolean" ? v : d;
    else if (typeof d === "number") out[k] = int(v, d);
    else if (k === "exempt_roles" || k === "exempt_channels" || k === "channels")
      out[k] = v === undefined ? d : ids(v);
    else out[k] = v === undefined ? d : strs(v);
  }
  return out as AutomodConfig;
}

/** Проверить и привести настройки фильтра с сайта. */
export function checkAutomodConfig(
  filter: AutomodFilter,
  input: Record<string, unknown>,
): { value: Record<string, unknown> } | { error: string } {
  const spec = AUTOMOD_SPECS[filter];
  const t = spec.title;
  const value: Record<string, unknown> = {};
  for (const k of ["enabled", "delete", "dm", "strike", "log", "alert"] as const)
    value[k] = input[k] === true;
  const minutes = Number(input.timeout_minutes ?? 0);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_TIMEOUT_MINUTES)
    return { error: `${t}: тайм-аут — целое число минут от 0 до ${MAX_TIMEOUT_MINUTES}.` };
  value.timeout_minutes = minutes;
  value.exempt_roles = ids(input.exempt_roles);
  value.exempt_channels = ids(input.exempt_channels);
  for (const p of spec.params) {
    const v = input[p.key];
    if (p.kind === "number") {
      const n = Number(v);
      if (!Number.isInteger(n) || n < (p.min ?? 0) || n > (p.max ?? 999_999))
        return { error: `${t}: «${p.label}» — целое число от ${p.min ?? 0} до ${p.max ?? 999_999}.` };
      value[p.key] = n;
    } else if (p.kind === "list") {
      const list = [
        ...new Set(
          strs(v)
            .map((d) => normalizeDomain(d))
            .filter(Boolean),
        ),
      ];
      if (list.length > 200) return { error: `${t}: не больше 200 доменов.` };
      const bad = list.find((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
      if (bad) return { error: `${t}: «${bad}» — не домен.` };
      value[p.key] = list;
    } else if (p.kind === "channels") {
      value[p.key] = ids(v);
    } else value[p.key] = v === true;
  }
  if (filter === "trap" && value.enabled && !(value.channels as string[]).length)
    return { error: `${t}: выберите хотя бы один канал-ловушку.` };
  if (value.enabled && !value.delete && !value.dm && !value.strike && !minutes && !value.log && !value.alert)
    return { error: `${t}: выберите хотя бы одно действие.` };
  return { value };
}

// ---------------- Проверки ----------------

export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}

const URL_RE = /\bhttps?:\/\/([^\s/?#<>]+)[^\s<>]*/gi;
const INVITE_RE = /\b(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/[\w-]+/i;

/** Домены ссылок в тексте. */
export function linkDomains(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((m) => normalizeDomain(m[1]!.replace(/:\d+$/, "")));
}

const domainIn = (domain: string, list: readonly string[]) =>
  list.some((d) => domain === d || domain.endsWith(`.${d}`));

export function findLink(text: string, allow: readonly string[]): string | null {
  return linkDomains(text).find((d) => !domainIn(d, allow)) ?? null;
}

export function findInvite(text: string): string | null {
  return text.match(INVITE_RE)?.[0] ?? null;
}

/** Настоящие домены, на которые похожи фишинговые. */
const REAL = [
  "discord.com",
  "discord.gg",
  "discordapp.com",
  "discord.media",
  "steamcommunity.com",
  "steampowered.com",
];
const LOOKALIKE =
  /(d[il1]sc[o0]r[dcl]|dis[ck]ord|disc0rd|steam(?:c[o0]mm?unit|communlty|cornmunity|powered))/i;

export function findScam(text: string, extra: readonly string[]): string | null {
  for (const d of linkDomains(text)) {
    if (domainIn(d, extra)) return d;
    if (LOOKALIKE.test(d) && !domainIn(d, REAL)) return d;
  }
  if (
    /\bnitro\b/i.test(text) &&
    /\b(free|бесплатн|gift|подар|раздач)/i.test(text) &&
    linkDomains(text).length
  )
    return "бесплатный Nitro со ссылкой";
  return null;
}

/** Доля заглавных среди букв, если букв не меньше minLetters; иначе null. */
export function capsPercent(text: string, minLetters: number): number | null {
  const letters = [...text.replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>|https?:\/\/\S+/g, "")].filter((c) =>
    /\p{L}/u.test(c),
  );
  const cased = letters.filter((c) => c.toLowerCase() !== c.toUpperCase());
  if (cased.length < minLetters) return null;
  const upper = cased.filter((c) => c === c.toUpperCase()).length;
  return Math.round((upper / cased.length) * 100);
}

export function countEmoji(text: string): number {
  const custom = text.match(/<a?:\w+:\d+>/g)?.length ?? 0;
  const plain = text.replace(/<a?:\w+:\d+>/g, "");
  const unicode =
    plain.match(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu)?.length ?? 0;
  return custom + unicode;
}

/** Самая длинная цепочка наложенных символов (диакритики) после одной буквы. */
export function zalgoRun(text: string): number {
  let best = 0;
  for (const m of text.matchAll(/\p{M}+/gu)) best = Math.max(best, [...m[0]].length);
  return best;
}

/** Упоминания людей и ролей в тексте; @everyone/@here отдельно. */
export function countMentions(text: string): { people: number; everyone: boolean } {
  const people = new Set(text.match(/<@[!&]?\d+>/g) ?? []).size;
  return { people, everyone: /@(everyone|here)\b/.test(text) };
}

/** Нормализованный текст для сравнения повторов. */
export const repeatKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

// ---------------- Ступени наказаний ----------------

export const LADDER_ACTIONS = ["none", "dm", "timeout", "warning", "kick", "ban"] as const;
export type LadderAction = (typeof LADDER_ACTIONS)[number];
export const LADDER_ACTION_LABELS: Readonly<Record<LadderAction, string>> = {
  none: "Только предупреждение",
  dm: "Сообщение в ЛС",
  timeout: "Тайм-аут",
  warning: "Выговор",
  kick: "Кик",
  ban: "Бан",
};

export const LADDER_AFTER = ["reset_keep_last", "reset_all", "repeat_last", "keep"] as const;
export type LadderAfter = (typeof LADDER_AFTER)[number];
export const LADDER_AFTER_LABELS: Readonly<Record<LadderAfter, string>> = {
  reset_keep_last: "Сбросить все предупреждения, кроме последнего",
  reset_all: "Сбросить все предупреждения, включая последнее",
  repeat_last: "Выполнять последнее действие для следующих предупреждений",
  keep: "Сохранять следующие предупреждения без действия",
};

export interface LadderStep {
  action: LadderAction;
  /** timeout: минуты. */
  minutes?: number;
  /** warning: срок выговора текстом («7 д», «2 н»); пусто — бессрочно. */
  duration?: string;
}

export interface Ladder {
  steps: LadderStep[];
  after: LadderAfter;
  /** Предупреждения старше стольких дней не считаются; 0 — не сгорают. */
  expire_days: number;
}

export const DEFAULT_LADDER: Ladder = {
  steps: [{ action: "dm" }, { action: "timeout", minutes: 60 }, { action: "warning", duration: "7 д" }],
  after: "repeat_last",
  expire_days: 30,
};

export const MAX_LADDER_STEPS = 10;

export function parseLadder(raw: unknown): Ladder {
  if (!isObj(raw)) return { ...DEFAULT_LADDER, steps: DEFAULT_LADDER.steps.map((s) => ({ ...s })) };
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).flatMap((s): LadderStep[] => {
    if (!isObj(s) || !(LADDER_ACTIONS as readonly string[]).includes(String(s.action))) return [];
    const step: LadderStep = { action: s.action as LadderAction };
    if (step.action === "timeout") step.minutes = int(s.minutes, 60);
    if (step.action === "warning" && typeof s.duration === "string" && s.duration.trim())
      step.duration = s.duration.trim();
    return [step];
  });
  return {
    steps: steps.slice(0, MAX_LADDER_STEPS),
    after: (LADDER_AFTER as readonly string[]).includes(String(raw.after))
      ? (raw.after as LadderAfter)
      : "repeat_last",
    expire_days: Math.max(0, int(raw.expire_days, DEFAULT_LADDER.expire_days)),
  };
}

/**
 * Что сделать на n-м действующем предупреждении (с 1): ступень и сброс после неё.
 * На последней ступени сброс по `after`; дальше — последняя ступень (`repeat_last`) или ничего (`keep`).
 */
export function ladderStep(
  ladder: Ladder,
  n: number,
): { step: LadderStep | null; index: number | null; reset: "none" | "keep_last" | "all" } {
  const { steps, after } = ladder;
  if (!steps.length || n < 1) return { step: null, index: null, reset: "none" };
  if (n <= steps.length) {
    const last = n === steps.length;
    return {
      step: steps[n - 1]!,
      index: n - 1,
      reset:
        last && after === "reset_keep_last" ? "keep_last" : last && after === "reset_all" ? "all" : "none",
    };
  }
  if (after === "repeat_last") return { step: steps.at(-1)!, index: steps.length - 1, reset: "none" };
  return { step: null, index: null, reset: "none" };
}

/** Проверить ступени с сайта. */
export function checkLadder(input: unknown): { value: Ladder } | { error: string } {
  if (!isObj(input) || !Array.isArray(input.steps)) return { error: "Ступени: неверное значение." };
  if (input.steps.length > MAX_LADDER_STEPS) return { error: `Ступени: не больше ${MAX_LADDER_STEPS}.` };
  const steps: LadderStep[] = [];
  for (const [i, s] of input.steps.entries()) {
    if (!isObj(s) || !(LADDER_ACTIONS as readonly string[]).includes(String(s.action)))
      return { error: `Ступень ${i + 1}: выберите действие.` };
    const step: LadderStep = { action: s.action as LadderAction };
    if (step.action === "timeout") {
      const m = Number(s.minutes);
      if (!Number.isInteger(m) || m < 1 || m > MAX_TIMEOUT_MINUTES)
        return { error: `Ступень ${i + 1}: тайм-аут от 1 до ${MAX_TIMEOUT_MINUTES} минут.` };
      step.minutes = m;
    }
    if (step.action === "warning") {
      const d = typeof s.duration === "string" ? s.duration.trim() : "";
      if (d && parseWarnDuration(d) === null)
        return { error: `Ступень ${i + 1}: срок выговора вида «3 д», «2 н», «12 ч»; пусто — бессрочно.` };
      if (d) step.duration = d;
    }
    steps.push(step);
  }
  if (!(LADDER_AFTER as readonly string[]).includes(String(input.after)))
    return { error: "Выберите, что делать после последней ступени." };
  const days = Number(input.expire_days ?? 0);
  if (!Number.isInteger(days) || days < 0 || days > 365)
    return { error: "Срок предупреждений: от 0 до 365 дней." };
  return { value: { steps, after: input.after as LadderAfter, expire_days: days } };
}
