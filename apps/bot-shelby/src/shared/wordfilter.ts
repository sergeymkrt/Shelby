/**
 * Фильтр слов: настройки и поиск запрещённых слов (utils/wordfilter.py старого бота).
 * Слово со звёздочкой на конце (`мат*`) ловит все слова, которые с него начинаются; без звёздочки — только
 * слово целиком. Можно задавать фразы с пробелами. Регистр и «ё/е» не важны.
 */
import { MAX_TIMEOUT_MINUTES, normalize, PY_WS, pySplit, Setting, stripStars, WORD } from "@shelby/core";
import type { SettingsStore } from "@shelby/db";

export { MAX_TIMEOUT_MINUTES, MAX_WORD_LEN, MAX_WORDS, normalize, parseWords } from "@shelby/core";

export interface FilterSettings {
  enabled: unknown;
  words: string[];
  /** удалить сообщение */
  delete: unknown;
  /** предупредить автора в ЛС */
  warn_dm: unknown;
  /** тайм-аут автору, 0 — без тайм-аута */
  timeout_minutes: number;
  /** сообщить в канал руководства */
  alert: unknown;
}

export const DEFAULTS: FilterSettings = {
  enabled: false,
  words: [],
  delete: true,
  warn_dm: true,
  timeout_minutes: 0,
  alert: false,
};

export const ACTION_LABELS: Record<string, string> = {
  delete: "Удалять сообщение",
  warn_dm: "Предупреждать в ЛС",
  alert: "Сообщать руководству",
};

/** ID сообщений, которые удалил фильтр: лог удалений их пропускает, запись уже есть в логе модерации. */
export const filteredMessageIds = new Set<string>();

/** int() в Python для настройки: число, строка с целым, bool; иначе null. */
function pyInt(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^\s*[+-]?\d+(?:_\d+)*\s*$/.test(value))
    return Number(value.replaceAll("_", ""));
  return null;
}

/** str() в Python для слова из настроек. */
function pyStrWord(value: unknown): string {
  if (typeof value === "boolean") return value ? "True" : "False";
  if (value === null || value === undefined) return "None";
  return String(value);
}

export async function getFilterSettings(
  settings: Pick<SettingsStore, "getSetting">,
): Promise<FilterSettings> {
  const value = (await settings.getSetting(Setting.WORD_FILTER)) || {};
  const cfg: Record<string, unknown> = { ...DEFAULTS };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, v] of Object.entries(value)) if (key in DEFAULTS) cfg[key] = v;
  }
  cfg.words = Array.isArray(cfg.words) ? cfg.words.map(pyStrWord).filter((w) => stripStars(w)) : [];
  const minutes = pyInt(cfg.timeout_minutes);
  cfg.timeout_minutes = minutes === null ? 0 : Math.max(0, Math.min(minutes, MAX_TIMEOUT_MINUTES));
  return cfg as unknown as FilterSettings;
}

const compiled = new Map<string, RegExp | null>();

function compile(words: string[]): RegExp | null {
  const key = JSON.stringify(words);
  if (compiled.has(key)) return compiled.get(key)!;
  const parts: string[] = [];
  for (const word of words) {
    const prefix = word.endsWith("*");
    const body = pySplit(word.replace(/\*+$/, ""))
      .map((piece) => piece.replace(/[.*+?^${}()|[\]\\\-/]/g, "\\$&"))
      .join(`[${PY_WS}]+`);
    if (body) parts.push(`(?<!${WORD})${body}` + (prefix ? `${WORD}*` : `(?!${WORD})`));
  }
  const pattern = parts.length > 0 ? new RegExp(parts.join("|"), "u") : null;
  if (compiled.size > 32) compiled.clear();
  compiled.set(key, pattern);
  return pattern;
}

/** Первое запрещённое слово (как оно написано в нормализованном тексте) или null. */
export function findMatch(text: string, words: string[]): string | null {
  const pattern = compile(words);
  if (!pattern) return null;
  return pattern.exec(normalize(text))?.[0] ?? null;
}
