/**
 * Сравнение с настоящими функциями старого бота: fixtures/python-parity.json собран
 * tools/parity/python_fixtures.py из кода medicine-bot. Если тест упал, TS-версия ведёт себя иначе, чем Python.
 */
import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/python-parity.json";
import { formatDuration, formatSize } from "../src/format";
import { dumpsPy, parseJson, pyStr } from "../src/pyjson";
import {
  normalizeLogCategory,
  parseAge,
  parseBool,
  parseDuration,
  parseUserId,
  sanitizeSingleLine,
  sanitizeThreadName,
} from "../src/validators";

describe(`совпадение с Python (${fixtures.source})`, () => {
  it.each(fixtures.sanitize_single_line)("sanitize_single_line(%j)", ({ text, max, result }) => {
    expect(sanitizeSingleLine(text, max)).toBe(result);
  });

  it.each(fixtures.sanitize_thread_name)("sanitize_thread_name(%j)", ({ text, result }) => {
    expect(sanitizeThreadName(text)).toBe(result);
  });

  it.each(fixtures.parse_duration)("parse_duration(%j)", ({ text, ms }) => {
    expect(parseDuration(text)).toBe(ms);
  });

  it.each(fixtures.parse_age)("parse_age(%j)", ({ text, result }) => {
    expect(parseAge(text)).toEqual(result);
  });

  it.each(fixtures.parse_user_id)("parse_user_id(%j)", ({ text, result }) => {
    expect(parseUserId(text)).toBe(result);
  });

  it.each(fixtures.parse_bool)("parse_bool(%j)", ({ value, result }) => {
    expect(parseBool(value)).toBe(result);
  });

  it.each(fixtures.normalize_log_category)("normalize_log_category(%j)", ({ text, result }) => {
    expect(normalizeLogCategory(text)).toBe(result);
  });

  it.each(fixtures.json)("json %j", ({ text, parsed, dumped, str }) => {
    const value = parseJson(text);
    expect(value).toEqual(parsed);
    // 1.0 после разбора в JS становится 1: отличить float от int нельзя (см. pyjson.ts).
    if (!text.includes("1.0]")) {
      expect(dumpsPy(value)).toBe(dumped);
      expect(pyStr(value)).toBe(str);
    }
  });

  it.each(fixtures.format_size)("format_size(%j)", ({ size, result }) => {
    expect(formatSize(size)).toBe(result);
  });

  it.each(fixtures.format_duration)("format_duration(%j)", ({ seconds, result }) => {
    expect(formatDuration(seconds)).toBe(result);
  });
});
