/**
 * Фильтр слов: разбор списка слов (utils/wordfilter.py старого бота). Общий для бота семьи и сайта:
 * сайт правит список в веб-панели бота с теми же правилами.
 */
import { casefold } from "./casefold";

export const MAX_WORDS = 300;
export const MAX_WORD_LEN = 64;
export const MAX_TIMEOUT_MINUTES = 40320; // 28 дней — предел тайм-аута Discord

// Python str.split()/\s: пробельные символы Unicode.
export const PY_WS =
  "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const SPLIT_WS = new RegExp(`[${PY_WS}]+`, "u");
export const WORD = "[\\p{L}\\p{N}_]"; // \w в Python: буквы, цифры (в т. ч. ²), подчёркивание

export function normalize(text: string): string {
  return casefold(text ?? "").replaceAll("ё", "е");
}

export function pySplit(text: string): string[] {
  return text.split(SPLIT_WS).filter(Boolean);
}

export function stripStars(text: string): string {
  return text.replace(/^\*+|\*+$/g, "");
}

/** Слова из текста модалки: по одному в строке или через запятую/точку с запятой. Без дублей, в исходном порядке. */
export function parseWords(raw: string): string[] {
  const result: string[] = [];
  for (const part of (raw ?? "").split(/[\n,;]+/)) {
    const word = Array.from(pySplit(normalize(part)).join(" "))
      .slice(0, MAX_WORD_LEN)
      .join("");
    if (stripStars(word) && !result.includes(word)) result.push(word);
  }
  return result.slice(0, MAX_WORDS);
}
