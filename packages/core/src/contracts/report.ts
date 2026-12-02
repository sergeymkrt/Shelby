/** Подача отчёта: количество, сумма, статик, ссылка, границы периода (cogs/contracts/domain.py). */
import { parseDigits, pyStrip, sanitizeSingleLine } from "../validators";
import { invalid } from "./errors";
import { formatG } from "./format";
import { pyFloatRepr } from "./numbers";
import { compilePattern, type ContractSettings } from "./settings";
import { zonedTime } from "./zone";

/** float(text) в Python: десятичная запись с «_» между цифрами, экспонента, inf/nan. null — не число. */
export function pyFloat(text: string): number | null {
  // float() понимает цифры любой письменности.
  const t = pyStrip(text).replace(/\p{Nd}/gu, (ch) => String(parseDigits(ch)));
  if (/^[+-]?(inf|infinity)$/i.test(t)) return t.startsWith("-") ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(t)) return Number.NaN;
  const digits = String.raw`\d(?:_?\d)*`;
  const re = new RegExp(`^[+-]?(?:${digits}(?:\\.(?:${digits})?)?|\\.${digits})(?:[eE][+-]?${digits})?$`);
  if (!re.test(t)) return null;
  return Number(t.replaceAll("_", ""));
}

export function parseQuantity(raw: string | null | undefined, label = "Количество"): number {
  const text = pyStrip(raw ?? "")
    .replaceAll(",", ".")
    .replaceAll(" ", "");
  const value = pyFloat(text);
  if (value === null) throw invalid(`${label}: нужно число.`);
  if (!Number.isFinite(value) || value <= 0) throw invalid(`${label}: число больше нуля.`);
  return value;
}

/** round(x, 6) в Python. */
export function round6(value: number): number {
  return Number(value.toFixed(6));
}

export interface QuantityOption {
  pricing: string;
  unit: string | null;
  allowFractional: number | boolean;
  altUnitLabel: string | null;
  altUnitFactor: number | null;
  minQuantity: number | null;
  maxQuantity: number | null;
}

/** Количество в основной единице. Поле второй единицы приоритетнее (значение × factor). */
export function resolveQuantity(
  option: QuantityOption,
  qtyRaw: string | null,
  altRaw: string | null,
): number {
  if (option.pricing !== "PER_UNIT") return 1;
  let quantity: number;
  if (altRaw && pyStrip(altRaw) && option.altUnitLabel) {
    quantity = parseQuantity(altRaw, `Количество (${option.altUnitLabel})`) * Number(option.altUnitFactor);
  } else if (qtyRaw && pyStrip(qtyRaw)) {
    quantity = parseQuantity(qtyRaw);
  } else {
    throw invalid("Укажи количество.");
  }
  quantity = round6(quantity);
  const unit = option.unit || "ед.";
  if (!option.allowFractional && !Number.isInteger(quantity)) {
    throw invalid(`Количество должно быть целым числом (${unit}).`);
  }
  if (option.minQuantity !== null && quantity < option.minQuantity) {
    throw invalid(`Минимум: ${formatG(option.minQuantity)} ${unit}.`);
  }
  if (option.maxQuantity !== null && quantity > option.maxQuantity) {
    throw invalid(`Максимум: ${formatG(option.maxQuantity)} ${unit}.`);
  }
  return quantity;
}

/** Десятичная запись числа (str(float) в Python) как [целое, степень десяти]. */
function toDecimal(text: string): [bigint, number] {
  const [mantissa, expText] = text.toLowerCase().split("e");
  const [int, frac = ""] = mantissa!.split(".");
  return [BigInt(`${int}${frac}`), Number(expText ?? 0) - frac.length];
}

/** round(price × quantity) по правилам арифметики (0.5 вверх), без ошибок float. */
export function totalAmount(price: number, quantity: number): number {
  const [qDigits, qExp] = toDecimal(pyFloatRepr(quantity));
  let value = BigInt(Math.trunc(price)) * qDigits;
  const exp = qExp;
  if (exp >= 0) return Number(value * 10n ** BigInt(exp));
  const negative = value < 0n;
  if (negative) value = -value;
  const scale = 10n ** BigInt(-exp);
  let result = value / scale;
  if ((value % scale) * 2n >= scale) result += 1n; // ROUND_HALF_UP: половина — от нуля
  return Number(negative ? -result : result);
}

export function validateStatic(
  raw: string,
  s: Pick<ContractSettings, "static_id_label" | "static_id_pattern">,
) {
  const value = sanitizeSingleLine(raw, 64);
  if (!value) throw invalid(`${s.static_id_label}: поле обязательно.`);
  if (s.static_id_pattern) {
    const pattern = compilePattern(s.static_id_pattern);
    if (pattern === null) throw new Error(`Неверный шаблон статика: ${s.static_id_pattern}`);
    if (!pattern.test(value)) throw invalid(`${s.static_id_label}: неверный формат.`);
  }
  return value;
}

export function validateLink(raw: string | null | undefined): string | null {
  const link = pyStrip(raw ?? "");
  if (!link) return null;
  if (!/^https?:\/\/\S{3,500}$/u.test(link)) {
    throw invalid("Ссылка на скриншот должна начинаться с http:// или https://.");
  }
  return link;
}

export const CONTRACT_PERIODS: Record<string, number> = { day: 1, week: 7, month: 30 };

const MSK_OFFSET_MS = 3 * 3600 * 1000;

/** isoformat() по Москве с микросекундами, как datetime в Python. */
function mskIso(date: Date): string {
  const msk = new Date(date.getTime() + MSK_OFFSET_MS);
  const base = msk.toISOString().slice(0, 19);
  const ms = msk.getUTCMilliseconds();
  return `${base}${ms ? `.${String(ms).padStart(3, "0")}000` : ""}+03:00`;
}

// datetime.strptime(text, "%d.%m.%Y")
const DATE_RE = /^(3[01]|[12][0-9]|0[1-9]|[1-9]| [1-9])\.(1[0-2]|0[1-9]|[1-9])\.([0-9]{4})$/;

/**
 * [since, until] в ISO для фильтра по created_at. Даты ДД.ММ.ГГГГ понимаются в поясе tz, «по» включительно.
 * created_at в базе — ISO-строки с московским смещением, сравниваются как строки, поэтому границы — по Москве.
 */
export function periodBounds(
  period: string | null,
  dateFrom: string | null,
  dateTo: string | null,
  tz = "Europe/Moscow",
  now: Date = new Date(),
): [string | null, string | null] {
  let since: string | null = null;
  let until: string | null = null;
  if (period && Object.hasOwn(CONTRACT_PERIODS, period)) {
    since = mskIso(new Date(now.getTime() - CONTRACT_PERIODS[period]! * 86_400_000));
  }
  const parse = (text: string, extraDays = 0): Date => {
    const match = DATE_RE.exec(pyStrip(text));
    const fail = () => invalid(`Дата «${text}»: нужен формат ДД.ММ.ГГГГ.`);
    if (!match) throw fail();
    const [day, month, year] = [Number(match[1]!.trim()), Number(match[2]), Number(match[3])];
    const check = new Date(0);
    check.setUTCFullYear(year, month - 1, day);
    if (year < 1 || check.getUTCMonth() !== month - 1) throw fail();
    // datetime(...).replace(tzinfo=tz) + timedelta(days): сдвиг по стенным часам, затем в пояс.
    check.setUTCDate(check.getUTCDate() + extraDays);
    return zonedTime(tz, check.getUTCFullYear(), check.getUTCMonth() + 1, check.getUTCDate());
  };
  if (dateFrom) since = mskIso(parse(dateFrom));
  if (dateTo) until = mskIso(parse(dateTo, 1));
  return [since, until];
}
