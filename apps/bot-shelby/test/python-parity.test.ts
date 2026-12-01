/**
 * Модули бота против настоящих функций старого бота (packages/core/test/fixtures/python-parity.json,
 * генератор — tools/parity/python_fixtures.py).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { quote } from "../src/modules/messagelog";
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
});
