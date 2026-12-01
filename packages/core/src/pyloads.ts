/**
 * json.loads из Python 3.13 (C-разборщик _json.c): те же значения и те же ошибки с тем же текстом и позицией.
 * Нужен там, где старый бот показывает пользователю ошибку разбора JSON («Неверный JSON: Expecting ',' delimiter
 * (строка 3, столбец 5)») и где важно отличать целые числа от дробных (color в эмбеде).
 *
 * Позиции — в символах Unicode (как индексы строк Python), строки и столбцы считаются с 1.
 */

/** Дробное число из JSON (Python float). Нужно, чтобы отличать 1.0 от 1 и записывать обратно как 1.0. */
export class PyFloat {
  constructor(readonly value: number) {}
  valueOf(): number {
    return this.value;
  }
}

export class PyJsonError extends Error {
  constructor(
    readonly msg: string,
    readonly pos: number,
    readonly lineno: number,
    readonly colno: number,
  ) {
    super(`${msg}: line ${lineno} column ${colno} (char ${pos})`);
    this.name = "JSONDecodeError";
  }
}

export interface PyLoadsOptions {
  /** Дробные числа как PyFloat (по умолчанию — обычные number). */
  markFloats?: boolean;
  /** Целые, которые не помещаются в number: "string" (по умолчанию, Discord ID) или "bigint". */
  bigInts?: "string" | "bigint";
}

class StopIteration {
  constructor(readonly pos: number) {}
}

const WS = new Set([" ", "\t", "\n", "\r"]);
const HEX = /^[0-9a-fA-F]$/;

export function pyLoads(text: string, options: PyLoadsOptions = {}): unknown {
  const s = Array.from(text);
  const fail = (msg: string, pos: number): never => {
    const before = s.slice(0, pos);
    const lineno = before.filter((ch) => ch === "\n").length + 1;
    const lastNl = before.lastIndexOf("\n");
    throw new PyJsonError(msg, pos, lineno, pos - lastNl);
  };
  const len = s.length;
  const end = len - 1;
  const skip = (idx: number) => {
    while (idx <= end && WS.has(s[idx]!)) idx++;
    return idx;
  };

  if (s[0] === "﻿") fail("Unexpected UTF-8 BOM (decode using utf-8-sig)", 0);

  function scanString(start: number): [string, number] {
    const begin = start - 1;
    let out = "";
    let idx = start;
    for (;;) {
      let next = idx;
      let c = "";
      for (; next < len; next++) {
        c = s[next]!;
        if (c === '"' || c === "\\") break;
        if (c.codePointAt(0)! <= 0x1f) fail("Invalid control character at", next);
      }
      if (!(c === '"' || c === "\\") || next >= len) fail("Unterminated string starting at", begin);
      out += s.slice(idx, next).join("");
      next++;
      if (c === '"') return [out, next];
      if (next === len) fail("Unterminated string starting at", begin);
      c = s[next]!;
      if (c !== "u") {
        idx = next + 1;
        const map: Record<string, string> = {
          '"': '"',
          "\\": "\\",
          "/": "/",
          b: "\b",
          f: "\f",
          n: "\n",
          r: "\r",
          t: "\t",
        };
        const ch = map[c];
        if (ch === undefined) fail("Invalid \\escape", idx - 2);
        out += ch;
        continue;
      }
      next++;
      let stop = next + 4;
      if (stop >= len) fail("Invalid \\uXXXX escape", next - 1);
      let code = 0;
      for (; next < stop; next++) {
        const digit = s[next]!;
        if (!HEX.test(digit)) fail("Invalid \\uXXXX escape", stop - 5);
        code = (code << 4) | parseInt(digit, 16);
      }
      if (code >= 0xd800 && code <= 0xdbff && stop + 6 < len && s[next] === "\\" && s[next + 1] === "u") {
        next += 2;
        stop += 6;
        let low = 0;
        for (; next < stop; next++) {
          const digit = s[next]!;
          if (!HEX.test(digit)) fail("Invalid \\uXXXX escape", stop - 5);
          low = (low << 4) | parseInt(digit, 16);
        }
        if (low >= 0xdc00 && low <= 0xdfff) code = 0x10000 + (((code - 0xd800) << 10) | (low - 0xdc00));
        else stop -= 6;
      }
      out += String.fromCodePoint(code);
      idx = stop;
    }
  }

  function matchNumber(start: number): [unknown, number] {
    let idx = start;
    if (s[idx] === "-") {
      idx++;
      if (idx > end) throw new StopIteration(start);
    }
    const isDigit = (i: number) => i <= end && s[i]! >= "0" && s[i]! <= "9";
    if (s[idx]! >= "1" && s[idx]! <= "9") {
      idx++;
      while (isDigit(idx)) idx++;
    } else if (s[idx] === "0") {
      idx++;
    } else {
      throw new StopIteration(start);
    }
    let isFloat = false;
    if (idx < end && s[idx] === "." && s[idx + 1]! >= "0" && s[idx + 1]! <= "9") {
      isFloat = true;
      idx += 2;
      while (isDigit(idx)) idx++;
    }
    if (idx < end && (s[idx] === "e" || s[idx] === "E")) {
      const eStart = idx;
      idx++;
      if (idx < end && (s[idx] === "-" || s[idx] === "+")) idx++;
      while (isDigit(idx)) idx++;
      if (s[idx - 1]! >= "0" && s[idx - 1]! <= "9") isFloat = true;
      else idx = eStart;
    }
    const literal = s.slice(start, idx).join("");
    if (isFloat) return [options.markFloats ? new PyFloat(Number(literal)) : Number(literal), idx];
    const value = Number(literal);
    if (Number.isSafeInteger(value)) return [value, idx];
    const big = BigInt(literal);
    return [options.bigInts === "bigint" ? big : big.toString(), idx];
  }

  function scanOnce(idx: number): [unknown, number] {
    if (idx >= len) throw new StopIteration(idx);
    const c = s[idx];
    const word = (w: string) => s.slice(idx, idx + w.length).join("") === w;
    switch (c) {
      case '"':
        return scanString(idx + 1);
      case "{":
        return parseObject(idx + 1);
      case "[":
        return parseArray(idx + 1);
      case "n":
        if (word("null")) return [null, idx + 4];
        break;
      case "t":
        if (word("true")) return [true, idx + 4];
        break;
      case "f":
        if (word("false")) return [false, idx + 5];
        break;
      case "N":
        if (word("NaN")) return [options.markFloats ? new PyFloat(NaN) : NaN, idx + 3];
        break;
      case "I":
        if (word("Infinity")) return [options.markFloats ? new PyFloat(Infinity) : Infinity, idx + 8];
        break;
      case "-":
        if (word("-Infinity")) return [options.markFloats ? new PyFloat(-Infinity) : -Infinity, idx + 9];
        break;
    }
    return matchNumber(idx);
  }

  function parseObject(start: number): [Record<string, unknown>, number] {
    const obj: Record<string, unknown> = {};
    let idx = skip(start);
    if (idx > end || s[idx] !== "}") {
      for (;;) {
        if (idx > end || s[idx] !== '"') fail("Expecting property name enclosed in double quotes", idx);
        const [key, afterKey] = scanString(idx + 1);
        idx = skip(afterKey);
        if (idx > end || s[idx] !== ":") fail("Expecting ':' delimiter", idx);
        idx = skip(idx + 1);
        const [value, afterValue] = scanOnce(idx);
        if (key === "__proto__")
          Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
        else obj[key] = value;
        idx = skip(afterValue);
        if (idx <= end && s[idx] === "}") break;
        if (idx > end || s[idx] !== ",") fail("Expecting ',' delimiter", idx);
        const comma = idx;
        idx = skip(idx + 1);
        if (idx <= end && s[idx] === "}") fail("Illegal trailing comma before end of object", comma);
      }
    }
    return [obj, idx + 1];
  }

  function parseArray(start: number): [unknown[], number] {
    const arr: unknown[] = [];
    let idx = skip(start);
    if (idx > end || s[idx] !== "]") {
      for (;;) {
        const [value, after] = scanOnce(idx);
        arr.push(value);
        idx = skip(after);
        if (idx <= end && s[idx] === "]") break;
        if (idx > end || s[idx] !== ",") fail("Expecting ',' delimiter", idx);
        const comma = idx;
        idx = skip(idx + 1);
        if (idx <= end && s[idx] === "]") fail("Illegal trailing comma before end of array", comma);
      }
    }
    return [arr, idx + 1];
  }

  let value: unknown;
  let idx: number;
  try {
    [value, idx] = scanOnce(skip(0));
  } catch (error) {
    if (error instanceof StopIteration) fail("Expecting value", error.pos);
    throw error;
  }
  idx = skip(idx);
  if (idx !== len) fail("Extra data", idx);
  return value;
}
