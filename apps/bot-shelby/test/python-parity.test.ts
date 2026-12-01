/**
 * Модули бота против настоящих функций старого бота (packages/core/test/fixtures/python-parity.json,
 * генератор — tools/parity/python_fixtures.py).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import type { CaseFileRow, CaseHistoryRow } from "@shelby/db";
import { quote } from "../src/modules/messagelog";
import { displayName, optionDescription, searchRows, sortRows } from "../src/shared/casefiles";
import { caseHistoryLine } from "../src/shared/profile";
import { findMatch, normalize, parseWords } from "../src/shared/wordfilter";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);

describe(`модули совпадают с Python (${fixtures.source})`, () => {
  it.each(fixtures.parse_words)("parse_words(%j)", ({ text, result }) => {
    expect(parseWords(text)).toEqual(result);
  });

  it.each(fixtures.find_match)("find_match(%j)", ({ words, text, result }) => {
    expect(findMatch(text, words)).toBe(result);
  });

  it.each(fixtures.wf_normalize)("normalize(%j)", ({ text, result }) => {
    expect(normalize(text)).toBe(result);
  });

  it.each(fixtures.quote)("_quote(%j)", ({ text, result }) => {
    expect(quote(text)).toBe(result);
  });

  const id = (v: unknown) => (v === null || v === undefined ? null : String(v));

  it.each(fixtures.case_history_line)("case_history_line(%j)", ({ row, result }) => {
    const item = {
      action: row.action,
      authorId: id(row.author_id),
      createdAt: row.created_at,
      oldValue: row.old_value,
      newValue: row.new_value,
      reason: row.reason,
    } as unknown as CaseHistoryRow;
    expect(caseHistoryLine(item)).toBe(result);
  });

  describe("панель дел", () => {
    const cf = fixtures.case_files;
    const rows: CaseFileRow[] = cf.rows.map((r) => ({
      discordId: String(r.discord_id),
      username: r.username,
      globalName: r.global_name,
      realName: r.real_name,
      static: r.static,
      inGameNick: r.in_game_nick,
      status: r.status,
    }));
    const names = new Map(Object.entries(cf.names));

    it("sort_rows", () => {
      expect(sortRows(rows, names).map((r) => r.discordId)).toEqual(cf.sorted);
    });

    it("display_name и option_description", () => {
      expect(rows.map((r) => displayName(r, names.get(r.discordId)))).toEqual(cf.display);
      expect(rows.map(optionDescription)).toEqual(cf.description);
    });

    it.each(cf.search)("search_rows(%j)", ({ query, result }) => {
      expect(searchRows(rows, query, names).map((r) => r.discordId)).toEqual(result);
    });
  });
});
