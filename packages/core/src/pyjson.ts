/**
 * JSON в том виде, в каком его пишет и читает старый бот (Python `json`).
 *
 * Зачем: настройки (`settings.value`) и метаданные логов (`logs.metadata`) хранятся как
 * `json.dumps(value, ensure_ascii=False)`, и Discord ID там — JSON-числа вроде 1488650733023789227.
 * Обычный `JSON.parse` округлит такое число (оно больше 2^53), а `JSON.stringify` запишет иначе.
 *
 * - `parseJson`: целые за пределами точности number возвращаются строками (Discord ID — строки по всему коду).
 * - `dumpsPy`: формат Python `json.dumps(..., ensure_ascii=False)`: разделители `", "` и `": "`,
 *   строки из 17–20 цифр (Discord ID) пишутся числами, как их писал старый бот.
 */

import { PyFloat } from "./pyloads";

type JsonReviverContext = { source?: string };

const BIG_INT_SOURCE = /^-?\d+$/;
/** Строка, которая на самом деле Discord ID: старый бот хранил такие значения числами. */
const SNOWFLAKE = /^\d{17,20}$/;

export function parseJson(text: string): unknown {
  // Третий аргумент reviver (исходный текст значения) есть в Node 21+ (JSON.parse source text access).
  return JSON.parse(text, function (
    this: unknown,
    _key: string,
    value: unknown,
    context?: JsonReviverContext,
  ) {
    if (
      typeof value === "number" &&
      !Number.isSafeInteger(value) &&
      context?.source &&
      BIG_INT_SOURCE.test(context.source)
    ) {
      return context.source;
    }
    return value;
  } as (this: unknown, key: string, value: unknown) => unknown);
}

/**
 * Как Python `json.dumps(value, ensure_ascii=False, default=str)`; с `indent` — как `json.dumps(..., indent=N)`
 * (элементы на отдельных строках, разделитель «,» без пробела).
 */
export function dumpsPy(value: unknown, options: { indent?: number } = {}): string {
  return dump(value, options.indent, 0);
}

function dump(value: unknown, indent: number | undefined, level: number): string {
  if (value === null || value === undefined) return "null";
  if (value instanceof PyFloat) return pyFloat(value.value);
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "bigint":
      return value.toString();
    case "number":
      return pyNumber(value);
    case "string":
      return SNOWFLAKE.test(value) ? value : pyString(value);
    case "object":
      break;
    default:
      return pyString(String(value));
  }
  if (value instanceof Date) return pyString(value.toISOString());
  const items: string[] = [];
  let open: string;
  let close: string;
  if (Array.isArray(value) || value instanceof Set) {
    [open, close] = ["[", "]"];
    for (const item of value) items.push(dump(item, indent, level + 1));
  } else {
    [open, close] = ["{", "}"];
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) items.push(`${pyString(k)}: ${dump(v, indent, level + 1)}`);
    }
  }
  if (items.length === 0) return open + close;
  if (indent === undefined) return `${open}${items.join(", ")}${close}`;
  const inner = "\n" + " ".repeat(indent * (level + 1));
  return `${open}${inner}${items.join("," + inner)}\n${" ".repeat(indent * level)}${close}`;
}

function pyString(text: string): string {
  // ensure_ascii=False: не-ASCII как есть; экранируются только кавычка, обратный слэш и управляющие символы.
  let out = '"';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

/**
 * Число как Python repr: целые как есть, дробные — фиксированно при показателе от -4 до 15,
 * иначе экспоненциально с минимум двумя цифрами показателя (1e-05, 1e+16).
 * Целое из JS всегда пишется без «.0»: отличить 2.0 от 2 после JSON.parse уже нельзя.
 */
function pyNumber(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity";
  // Целое пишется цифрами (Python int). Целые больше 2^53 из базы приходят строками (parseJson),
  // поэтому оставшиеся числа от 1e16 — это float, и Python пишет их экспонентой (1e+16).
  if (Number.isInteger(value) && Math.abs(value) < 1e16) return String(value);
  return pyFloat(value);
}

/** repr(float) в Python: 1.0, 0.0001, 1e-05, 1e+16, inf/nan в JSON — NaN/Infinity. */
function pyFloat(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity";
  const [mantissa, expText] = value.toExponential().split("e") as [string, string];
  const exp = Number(expText);
  if (exp >= -4 && exp < 16) {
    // Фиксированная запись из кратчайших цифр (как repr): собираем из мантиссы, чтобы не получить экспоненту JS.
    const digits = mantissa.replace("-", "").replace(".", "");
    const sign = value < 0 || Object.is(value, -0) ? "-" : "";
    let text: string;
    if (exp >= 0) {
      const intPart = digits.slice(0, exp + 1).padEnd(exp + 1, "0");
      const frac = digits.slice(exp + 1);
      text = `${intPart}.${frac || "0"}`;
    } else {
      text = `0.${"0".repeat(-exp - 1)}${digits}`;
    }
    return sign + text;
  }
  const sign = exp < 0 ? "-" : "+";
  return `${mantissa}e${sign}${String(Math.abs(exp)).padStart(2, "0")}`;
}

/** Как str(value) в Python: строка как есть, остальное — repr (['a', 1], {'k': None}, True). */
export function pyStr(value: unknown): string {
  return typeof value === "string" ? value : pyRepr(value);
}

/** Как repr(value) в Python для JSON-подобных значений. */
export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (value instanceof PyFloat)
    return pyFloat(value.value).replace("-Infinity", "-inf").replace("Infinity", "inf").replace("NaN", "nan");
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return pyNumber(value).replace("Infinity", "inf").replace("NaN", "nan");
  if (typeof value === "bigint") return value.toString();
  // Discord ID в TS — строки, а в Python — int: выводим цифрами.
  if (typeof value === "string") return SNOWFLAKE.test(value) ? value : pyReprString(value);
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(", ")}]`;
  if (value instanceof Set) return value.size ? `{${[...value].map(pyRepr).join(", ")}}` : "set()";
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    return `{${entries.map(([k, v]) => `${pyReprString(k)}: ${pyRepr(v)}`).join(", ")}}`;
  }
  return pyReprString(String(value));
}

// Непечатаемые для Python str.isprintable(): Cc, Cf, Cs, Co, Cn, Zl, Zp, Zs (обычный пробел проверяется отдельно).
const NON_PRINTABLE = /^[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]$/u;

function pyReprString(text: string): string {
  // Python берёт одинарные кавычки, а двойные — только если в строке есть ' и нет ".
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  let out = quote;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === quote) out += "\\" + quote;
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch !== " " && NON_PRINTABLE.test(ch)) {
      // repr экранирует то, что str.isprintable() считает непечатаемым.
      const hex = code.toString(16);
      out +=
        code <= 0xff
          ? "\\x" + hex.padStart(2, "0")
          : code <= 0xffff
            ? "\\u" + hex.padStart(4, "0")
            : "\\U" + hex.padStart(8, "0");
    } else out += ch;
  }
  return out + quote;
}
