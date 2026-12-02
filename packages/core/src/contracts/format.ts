/** Числа, деньги и количество в отчётах контрактов, как format_* в cogs/contracts/domain.py. */
import { pyFixed } from "../format";
import { NUMBER_LOCALES, type ContractSettings } from "./settings";

/** Разделители тысяч «,» для целой части (f"{n:,}"). */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Python f"{value:,.3f}".rstrip("0").rstrip(".") или f"{int(value):,}" для целых. */
function pythonNumber(value: number): string {
  if (Number.isInteger(value)) {
    const sign = value < 0 ? "-" : "";
    return sign + groupThousands(BigInt(Math.trunc(Math.abs(value))).toString());
  }
  const fixed = pyFixed(value, 3);
  const negative = fixed.startsWith("-");
  const [int, frac] = (negative ? fixed.slice(1) : fixed).split(".");
  const text = `${negative ? "-" : ""}${groupThousands(int!)}.${frac}`;
  return text.replace(/0+$/, "").replace(/\.$/, "");
}

export function formatNumber(value: number, s: Pick<ContractSettings, "number_locale">): string {
  const sep = NUMBER_LOCALES[s.number_locale] ?? ",";
  let text = pythonNumber(value);
  if (sep !== ",") {
    const decimalSep = s.number_locale === "ru-RU" || s.number_locale === "de-DE" ? "," : ".";
    text = text.replaceAll(",", "\0").replaceAll(".", decimalSep).replaceAll("\0", sep);
  }
  return text;
}

export function formatMoney(
  amount: number,
  s: Pick<ContractSettings, "number_locale" | "currency_symbol" | "currency_position">,
): string {
  const number = formatNumber(amount, s);
  return s.currency_position === "prefix"
    ? `${s.currency_symbol}${number}`
    : `${number} ${s.currency_symbol}`.trim();
}

export function formatQuantity(
  quantity: number,
  unit: string | null,
  s: Pick<ContractSettings, "number_locale">,
): string {
  return unit ? `${formatNumber(quantity, s)} ${unit}`.trim() : formatNumber(quantity, s);
}

export function optionPriceText(
  option: { price: number; pricing: string; unit: string | null },
  s: Pick<ContractSettings, "number_locale" | "currency_symbol" | "currency_position">,
): string {
  const price = formatMoney(option.price, s);
  return option.pricing === "PER_UNIT" ? `${price} за ${option.unit || "ед."}` : price;
}

/** Python f"{value:g}": 6 значащих цифр, без хвостовых нулей, экспонента при exp < -4 или >= 6. */
export function formatG(value: number): string {
  if (value === 0) return Object.is(value, -0) ? "-0" : "0";
  if (!Number.isFinite(value)) return Number.isNaN(value) ? "nan" : value > 0 ? "inf" : "-inf";
  const [mantissa, expText] = value.toExponential(5).split("e");
  const exp = Number(expText);
  if (exp >= -4 && exp < 6) {
    return value
      .toFixed(Math.max(0, 5 - exp))
      .replace(/(\.\d*?)0+$/, "$1")
      .replace(/\.$/, "");
  }
  const m = mantissa!.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return `${m}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
}
