/** Чёрный список: оформление записей и страницы списка (utils/blacklist.py, cogs/blacklist.py), без Discord. */
import { charLength, pyStrip, sliceChars } from "./validators";

export const BLACKLIST_MAX_LIST_CHARS = 3900; // описание эмбеда до 4096 символов

export interface BlacklistEntryLike {
  id: number;
  static: string | null;
  discordId: string | null;
  reason: string;
}

/** «Статик `132056` · <@123> (`123`)». */
export function entryWho(entry: Pick<BlacklistEntryLike, "static" | "discordId">): string {
  const parts: string[] = [];
  if (entry.static) parts.push(`Статик \`${entry.static}\``);
  if (entry.discordId) parts.push(`<@${entry.discordId}> (\`${entry.discordId}\`)`);
  return parts.join(" · ") || "—";
}

/** number — порядковый номер в списке (1, 2, 3…); без него — ID записи «#id» (для логов). */
export function entryLine(entry: BlacklistEntryLike, showReason: boolean, number?: number): string {
  let line =
    number !== undefined ? `**${number}.** ${entryWho(entry)}` : `**#${entry.id}** ${entryWho(entry)}`;
  if (showReason) {
    const reason = charLength(entry.reason) <= 150 ? entry.reason : `${sliceChars(entry.reason, 149)}…`;
    line += `\n└ ${reason}`;
  }
  return line;
}

/** Тексты сообщений списка. Записи нумеруются подряд с 1 по порядку списка, а не по ID. */
export function listPages(entries: BlacklistEntryLike[], showReason: boolean): string[] {
  const pages: string[] = [];
  let current = "";
  entries.forEach((entry, i) => {
    const line = entryLine(entry, showReason, i + 1);
    if (current && charLength(current) + charLength(line) + 2 > BLACKLIST_MAX_LIST_CHARS) {
      pages.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${line}` : line;
  });
  pages.push(current || "Список пуст.");
  return pages;
}

// str.splitlines(): \n, \r, \r\n, \v, \f, \x1c, \x1d, \x1e, \x85, \u2028, \u2029.
// eslint-disable-next-line no-control-regex -- \u0443\u043f\u0440\u0430\u0432\u043b\u044f\u044e\u0449\u0438\u0435 \u0441\u0438\u043c\u0432\u043e\u043b\u044b \u0437\u0434\u0435\u0441\u044c \u0438 \u0435\u0441\u0442\u044c \u0440\u0430\u0437\u0434\u0435\u043b\u0438\u0442\u0435\u043b\u0438 \u0441\u0442\u0440\u043e\u043a Python
const LINE_BREAK = new RegExp("\r\n|[\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]", "u");

/** Python str.splitlines() без хвостовой пустой строки. */
export function pySplitlines(text: string): string[] {
  if (!text) return [];
  const parts = text.split(LINE_BREAK);
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/** Многострочный текст: строки без пробелов по краям, не длиннее limit символов, пустой — null. */
export function cleanText(raw: string | null | undefined, limit: number): string | null {
  const text = pySplitlines(pyStrip(String(raw ?? "")))
    .map(pyStrip)
    .join("\n");
  return sliceChars(text, limit) || null;
}
