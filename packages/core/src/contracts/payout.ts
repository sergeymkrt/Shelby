/**
 * Сборка файла выплат: группировка строк по получателю и вывод по шаблонам (utils/payout_file.py).
 * На вход — записи с полями staticId, memberId, totalAmount и categoryName.
 */
import { localParts } from "./zone";

export const LINE_PLACEHOLDERS = ["staticId", "amount", "comment", "memberId", "count"];
export const NAME_PLACEHOLDERS = ["dd", "MM", "yy", "yyyy", "HH", "mm", "ss"];
// \w в Python — буквы и цифры любых письменностей и «_».
const PLACEHOLDER = /\{([\p{L}\p{N}_]+)\}/gu;
/** Символы, недопустимые в имени файла (Windows строже всех). */
// eslint-disable-next-line no-control-regex -- управляющие символы и есть то, что заменяем
const BAD_FILENAME = /[\\/:*?"<>|\x00-\x1f]/g;

export interface PayoutLine {
  staticId: string;
  memberId: string;
  amount: number;
  count: number;
  categories: string[];
}

export interface PayoutFile {
  name: string | null;
  content: string | null;
  lines: PayoutLine[];
  total: number;
}

export interface PayoutRow {
  staticId: string;
  memberId: string;
  totalAmount: number;
  categoryName: string;
}

export function unknownPlaceholders(template: string, allowed: readonly string[]): string[] {
  return [...template.matchAll(PLACEHOLDER)].map((m) => m[1]!).filter((name) => !allowed.includes(name));
}

/** {name} → значение; неизвестные плейсхолдеры остаются как есть. */
export function render(template: string, values: Record<string, unknown>): string {
  return template.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
}

/** groupBy: "staticId" или "memberId". Порядок — по первому появлению получателя. */
export function groupRows(rows: Iterable<PayoutRow>, groupBy: string): PayoutLine[] {
  const groups = new Map<string, PayoutLine>();
  for (const row of rows) {
    const key = groupBy === "memberId" ? `m:${row.memberId}` : `s:${row.staticId}`;
    let line = groups.get(key);
    if (!line) {
      line = { staticId: row.staticId, memberId: row.memberId, amount: 0, count: 0, categories: [] };
      groups.set(key, line);
    }
    line.staticId = row.staticId; // при группировке по участнику — последний указанный статик
    line.amount += row.totalAmount;
    line.count += 1;
    if (!line.categories.includes(row.categoryName)) line.categories.push(row.categoryName);
  }
  return [...groups.values()];
}

const pad = (n: number) => String(n).padStart(2, "0");

export function fileName(pattern: string, when: Date, tz: string): string {
  const t = localParts(when, tz);
  const values = {
    dd: pad(t.day),
    MM: pad(t.month),
    yy: pad(t.year % 100),
    yyyy: String(t.year),
    HH: pad(t.hour),
    mm: pad(t.minute),
    ss: pad(t.second),
  };
  const name = render(pattern, values).replace(BAD_FILENAME, "_").trim() || "payout.txt";
  return Array.from(name).slice(0, 100).join("");
}

export function buildPayoutFile(
  rows: Iterable<PayoutRow>,
  options: {
    when: Date;
    tz: string;
    groupBy: string;
    header: string;
    lineTemplate: string;
    namePattern: string;
    multiCategoryComment: string;
  },
): PayoutFile {
  const lines = groupRows(rows, options.groupBy);
  if (lines.length === 0) return { name: null, content: null, lines: [], total: 0 };
  const out = options.header ? [options.header] : [];
  for (const line of lines) {
    const comment = line.categories.length === 1 ? line.categories[0]! : options.multiCategoryComment;
    out.push(
      render(options.lineTemplate, {
        staticId: line.staticId,
        amount: line.amount,
        comment,
        memberId: line.memberId,
        count: line.count,
      }),
    );
  }
  return {
    name: fileName(options.namePattern, options.when, options.tz),
    content: `${out.join("\n")}\n`,
    lines,
    total: lines.reduce((sum, line) => sum + line.amount, 0),
  };
}
