/** Время по Москве и форматирование чисел так же, как в старом боте (Python). */

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const HAS_OFFSET = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

/**
 * Время из базы (ISO-строка) как Date. Как `datetime.fromisoformat` в старом боте:
 * без часового пояса время считается московским. null — если строка не разбирается.
 */
export function parseIso(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  let text = iso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += "T00:00:00";
  if (!HAS_OFFSET.test(text)) text += "+03:00";
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : new Date(ms);
}

/** Части московской даты и времени (для «сегодня по Москве», «наступило ли 05:00»). */
export function mskParts(date: Date = new Date()) {
  const msk = new Date(date.getTime() + MSK_OFFSET_MS);
  const iso = msk.toISOString();
  return {
    /** YYYY-MM-DD */
    date: iso.slice(0, 10),
    /** HH:MM */
    time: iso.slice(11, 16),
    year: msk.getUTCFullYear(),
    month: msk.getUTCMonth() + 1,
    day: msk.getUTCDate(),
  };
}

/** Метка Discord «<t:…:D>» для времени из базы; пустое — «—», неразбираемое — как есть (iso_date). */
export function discordTimestamp(iso: string | null | undefined, style = "D"): string {
  if (!iso) return "—";
  const date = parseIso(iso);
  if (!date) return iso;
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}

/** Упоминание автора записи или «система», если автора нет. */
export function mentionOrSystem(userId: string | null | undefined): string {
  return userId ? `<@${userId}>` : "система";
}

/** «2д 3ч 5м», «4м 10с»: нулевые старшие единицы не показываются, не больше трёх частей. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  const parts: [number, string][] = [
    [Math.floor(seconds / 86400), "д"],
    [Math.floor((seconds % 86400) / 3600), "ч"],
    [Math.floor((seconds % 3600) / 60), "м"],
    [seconds % 60, "с"],
  ];
  while (parts.length > 1 && parts[0]![0] === 0) parts.shift();
  return parts
    .slice(0, 3)
    .map(([value, unit]) => `${value}${unit}`)
    .join(" ");
}

/** Размер файла: «512 Б», «1.5 КБ», «2.0 МБ», «1.1 ГБ» (format_size). */
export function formatSize(size: number | null | undefined): string {
  if (size === null || size === undefined) return "?";
  let value = size;
  for (const unit of ["Б", "КБ", "МБ"]) {
    if (value < 1024) return unit === "Б" ? `${pyFixed(value, 0)} ${unit}` : `${pyFixed(value, 1)} ${unit}`;
    value /= 1024;
  }
  return `${pyFixed(value, 1)} ГБ`;
}

/**
 * Python `f"{value:.Nf}"`: точная половина округляется к чётному (1.25 → «1.2»), а `toFixed` — вверх.
 */
export function pyFixed(value: number, digits: number): string {
  if (!Number.isFinite(value)) return value.toFixed(digits);
  // Точное значение double: mantissa × 2^exp, затем round-half-even на digits знаков.
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const negative = bits >> 63n === 1n;
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & ((1n << 52n) - 1n);
  let exponent: number;
  if (exponentBits === 0) {
    exponent = -1074;
  } else {
    mantissa |= 1n << 52n;
    exponent = exponentBits - 1075;
  }
  let numerator = mantissa * 10n ** BigInt(digits);
  let quotient: bigint;
  if (exponent >= 0) {
    quotient = numerator << BigInt(exponent);
  } else {
    const denominator = 1n << BigInt(-exponent);
    quotient = numerator / denominator;
    const twice = (numerator % denominator) * 2n;
    if (twice > denominator || (twice === denominator && quotient % 2n === 1n)) quotient += 1n;
  }
  numerator = quotient;
  let text = numerator.toString().padStart(digits + 1, "0");
  if (digits > 0) text = `${text.slice(0, -digits)}.${text.slice(-digits)}`;
  return negative ? `-${text}` : text;
}

/**
 * datetime.astimezone(MSK).isoformat() из Python: «2024-01-01T15:00:00.123000+03:00»,
 * а при нулевых миллисекундах — без дробной части, как у Python.
 */
export function mskIsoformat(date: Date): string {
  const msk = new Date(date.getTime() + 3 * 3600 * 1000);
  const base = msk.toISOString().slice(0, 19);
  const ms = msk.getUTCMilliseconds();
  return `${base}${ms ? `.${String(ms).padStart(3, "0")}000` : ""}+03:00`;
}
