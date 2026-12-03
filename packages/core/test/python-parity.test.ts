/**
 * Сравнение с настоящими функциями старого бота: fixtures/python-parity.json собран из кода medicine-bot
 * (генератор удалён вместе со старым ботом, образцы заморожены). Если тест упал, TS-версия ведёт себя
 * иначе, чем Python.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type fixtureData from "./fixtures/python-parity.json";
import { cleanText, entryLine, entryWho, listPages, type BlacklistEntryLike } from "../src/blacklist";
import { formatBirthday, fromIso, parseBirthday, parseTime, toIso, ageOn, years } from "../src/birthdays";
import { normalizeFaction } from "../src/factions";
import {
  formatWarnDuration,
  parseWarnDuration,
  timedeltaStr,
  warningLine,
  warningPages,
  type WarningLike,
} from "../src/punishments";
import { formatDuration, formatSize } from "../src/format";
import { generateNickname } from "../src/nickname";
import { exportMessages, MessageJsonError, parseMessages } from "../src/message-json";
import { dumpsPy, parseJson, pyStr } from "../src/pyjson";
import { PyJsonError, pyLoads } from "../src/pyloads";
import {
  normalizeLogCategory,
  parseAge,
  parseBool,
  parseDuration,
  parseUserId,
  pyStrip,
  sanitizeSingleLine,
  sanitizeThreadName,
} from "../src/validators";

// Читаем через JSON.parse: в образцах есть одиночные суррогаты, их не принимает импорт JSON в Vite.
const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("./fixtures/python-parity.json", import.meta.url), "utf8"),
);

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

  it.each(fixtures.parse_age_extra)("parse_age(%j)", ({ text, result }) => {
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

  it.each(fixtures.strip)("strip(%j)", ({ text, result }) => {
    expect(pyStrip(text)).toBe(result);
  });

  it.each(fixtures.json)("json %j", ({ text, parsed, dumped, str }) => {
    const value = parseJson(text);
    expect(value).toEqual(parsed);
    // 1.0 после JSON.parse становится 1: отличить float от int здесь нельзя (это умеет pyLoads).
    if (!text.includes("1.0]")) {
      expect(dumpsPy(value)).toBe(dumped);
      expect(pyStr(value)).toBe(str);
    }
  });

  it.each(fixtures.json_errors)("json.loads(%j)", (c) => {
    if (c.ok) {
      expect(() => pyLoads(c.text)).not.toThrow();
      return;
    }
    let error: unknown;
    try {
      pyLoads(c.text);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(PyJsonError);
    const e = error as PyJsonError;
    expect([e.msg, e.pos, e.lineno, e.colno]).toEqual([c.msg, c.pos, c.lineno, c.colno]);
  });

  it.each(fixtures.json_dumps)("json.dumps(json.loads(%j))", ({ text, dumped }) => {
    expect(dumpsPy(pyLoads(text, { markFloats: true, bigInts: "bigint" }))).toBe(dumped);
  });

  it.each(fixtures.parse_messages)("parse_messages(%j)", (c) => {
    if ("error" in c && c.error !== undefined) {
      let error: unknown;
      try {
        parseMessages(c.text);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(MessageJsonError);
      expect((error as Error).message).toBe(c.error);
      return;
    }
    const messages = parseMessages(c.text);
    expect(dumpsPy(messages)).toBe(c.stored);
    expect(exportMessages(messages)).toBe(c.exported);
  });

  it.each(fixtures.format_size)("format_size(%j)", ({ size, result }) => {
    expect(formatSize(size)).toBe(result);
  });

  it.each(fixtures.format_duration)("format_duration(%j)", ({ seconds, result }) => {
    expect(formatDuration(seconds)).toBe(result);
  });

  it.each(fixtures.generate_nickname)("generate_nickname(%j)", ({ game, name, result }) => {
    expect(generateNickname(game, name)).toBe(result);
  });

  const [ty, tm, td] = fixtures.today.split("-").map(Number) as [number, number, number];
  const today = { year: ty, month: tm, day: td };

  it.each(fixtures.parse_birthday)("parse_birthday(%j)", (c) => {
    const [date, error] = parseBirthday(c.text, today);
    expect(error).toBe(c.error);
    expect(date ? toIso(date) : null).toBe(c.iso);
    expect(date ? ageOn(date, today) : null).toBe(c.age);
  });

  it.each(fixtures.from_iso)("from_iso(%j)", (c) => {
    const date = fromIso(c.value);
    expect(date ? toIso(date) : null).toBe(c.iso);
    expect(formatBirthday(c.value)).toBe(c.formatted);
  });

  it.each(fixtures.years)("years(%j)", ({ n, result }) => {
    expect(years(n)).toBe(result);
  });

  it.each(fixtures.parse_time)("parse_time(%j)", ({ text, result }) => {
    expect(parseTime(text)).toBe(result);
  });

  it.each(fixtures.normalize_faction)("normalize_faction(%j)", ({ text, result }) => {
    expect(normalizeFaction(text)).toBe(result);
  });

  it.each(fixtures.parse_warn_duration)("parse_warn_duration(%j)", ({ text, ms }) => {
    expect(parseWarnDuration(text)).toBe(ms);
  });

  it.each(fixtures.warn_format_duration)("format_duration(%j)", ({ seconds, result }) => {
    expect(formatWarnDuration(seconds * 1000)).toBe(result);
  });

  it.each(fixtures.timedelta_str)("str(timedelta(%j))", ({ seconds, result }) => {
    expect(timedeltaStr(seconds * 1000)).toBe(result);
  });

  const warnings: WarningLike[] = fixtures.warnings.map((w) => ({
    id: w.id,
    userId: String(w.user_id),
    authorId: String(w.author_id),
    reason: w.reason,
    expiresAt: w.expires_at,
    evidence: w.evidence,
  }));

  it("warning_line", () => {
    expect(warnings.map(warningLine)).toEqual(fixtures.warning_lines);
  });

  it("warning_pages", () => {
    expect(warningPages([])).toEqual(fixtures.warning_pages.empty);
    const many = Array.from({ length: 39 }, (_, i) => ({ ...warnings[1]!, id: i + 1 }));
    expect(warningPages(many)).toEqual(fixtures.warning_pages.many);
  });

  describe("чёрный список", () => {
    const bl = fixtures.blacklist;
    const entries: BlacklistEntryLike[] = bl.entries.map((e) => ({
      id: e.id,
      static: e.static,
      discordId: e.discord_id === null ? null : String(e.discord_id),
      reason: e.reason,
    }));

    it("entry_who и entry_line", () => {
      expect(entries.map(entryWho)).toEqual(bl.who);
      expect(entries.map((e) => entryLine(e, true))).toEqual(bl.line);
      expect(entries.map((e, i) => entryLine(e, false, i + 1))).toEqual(bl.line_numbered);
    });

    it("list_pages", () => {
      expect(listPages([], true)).toEqual(bl.pages_empty);
      const many = Array.from({ length: 29 }, (_, i) => ({ ...entries[1]!, id: i + 1 }));
      expect(listPages(many, true)).toEqual(bl.pages_many);
      expect(listPages(entries, false)).toEqual(bl.pages_no_reason);
    });
  });

  it.each(fixtures.clean_text)("clean_text(%j)", ({ text, result }) => {
    expect(cleanText(text, 1000)).toBe(result);
  });
});
