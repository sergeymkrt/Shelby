import { SITE_MEDIA_KEY } from "./content";

/**
 * Публичный EMS (этап 6): устав (Б2) и прейскурант (Б4) — проверка того, что прислал редактор,
 * порядок статей и разбор текста устава для импорта.
 */

export const CHARTER_LIMITS = {
  chapterTitle: 200,
  articleTitle: 300,
  articleBody: 20000,
  /** Номер статьи: «1.1», «12.3.4». */
  number: 16,
  sheetTitle: 100,
  sheets: 30,
  sheetItems: 300,
  note: 2000,
  /** Текст всего устава для загрузки, с разметкой форума. */
  importText: 400_000,
} as const;

/** Номер статьи — числа через точку: «1.1», «3.12.2». */
export const ARTICLE_NUMBER = /^\d{1,3}(\.\d{1,3}){1,3}$/;

/** Номера статей по-человечески: 1.2 раньше 1.10. */
export function compareArticleNumbers(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

export interface CharterChapterInput {
  number: number;
  title: string;
}

export interface CharterArticleInput {
  number: string;
  title: string;
  body: string;
}

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\r\n/g, "\n").trim();
  return t.length <= max ? t : null;
};

export function checkChapter(raw: { number: unknown; title: unknown }): string | CharterChapterInput {
  const number = Number(raw.number);
  if (!Number.isInteger(number) || number < 1 || number > 999) return "Номер главы — целое число от 1.";
  const title = clean(raw.title, CHARTER_LIMITS.chapterTitle);
  if (!title) return `Название главы — от 1 до ${CHARTER_LIMITS.chapterTitle} знаков.`;
  return { number, title: title.replace(/\s+/g, " ") };
}

/** Статья: номер начинается с номера главы («2.…» в главе 2), текст обязателен, заголовок — нет. */
export function checkArticle(
  raw: { number: unknown; title: unknown; body: unknown },
  chapterNumber: number,
): string | CharterArticleInput {
  const number = typeof raw.number === "string" ? raw.number.trim().replace(/\.$/, "") : "";
  if (!ARTICLE_NUMBER.test(number)) return "Номер статьи — числа через точку, например 2.4.";
  if (Number(number.split(".")[0]) !== chapterNumber)
    return `Статья главы ${chapterNumber} начинается с «${chapterNumber}.».`;
  const title = clean(raw.title ?? "", CHARTER_LIMITS.articleTitle);
  if (title === null) return `Заголовок — до ${CHARTER_LIMITS.articleTitle} знаков.`;
  const body = clean(raw.body, CHARTER_LIMITS.articleBody);
  if (!body) return `Текст статьи — от 1 до ${CHARTER_LIMITS.articleBody} знаков.`;
  return { number, title: title.replace(/\s+/g, " "), body };
}

export const CHARTER_MARKS = ["note", "explain", "except"] as const;
export type CharterMark = (typeof CHARTER_MARKS)[number];
export const CHARTER_MARK_TITLE: Record<CharterMark, string> = {
  note: "Примечание",
  explain: "Пояснение",
  except: "Исключение",
};

/**
 * Текст статьи по частям: обычный и пометки. Пометка — строка «Примечание: …», «Пояснение: …» или
 * «Исключение: …»; тянется до пустой строки или следующей пометки.
 */
export function splitCharterBody(body: string): { mark: CharterMark | null; text: string }[] {
  const out: { mark: CharterMark | null; lines: string[] }[] = [];
  let cur: { mark: CharterMark | null; lines: string[] } | null = null;
  const open = (mark: CharterMark | null, line: string) => {
    cur = { mark, lines: [line] };
    out.push(cur);
  };
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const m = /^\s*(?:\*\*)?(примечани[ея]|пояснени[ея]|исключени[ея])(?:\*\*)?:(?:\*\*)?\s*(.*)$/i.exec(
      line,
    );
    const last = cur as { mark: CharterMark | null; lines: string[] } | null;
    if (m) {
      const w = m[1]!.toLowerCase();
      open(w.startsWith("прим") ? "note" : w.startsWith("поя") ? "explain" : "except", m[2]!);
    } else if (!last || (last.mark && !line.trim())) open(null, line);
    else last.lines.push(line);
  }
  return out
    .map((x) => ({ mark: x.mark, text: x.lines.join("\n").trim() }))
    .filter((x) => x.mark !== null || x.text);
}

export interface ParsedCharter {
  chapters: (CharterChapterInput & { articles: CharterArticleInput[] })[];
  /** Строки, которые не удалось отнести ни к одной статье. */
  skipped: string[];
}

/** Разметка форума: картинки убираем целиком, у остальных тегов — только скобки. */
function stripBbCode(text: string): string {
  return text
    .replace(/\[img\b[^\]]*\][\s\S]*?\[\/img\]/gi, "")
    .replace(/\[\*\]\s*/g, "- ")
    .replace(
      /\[\/?(?:b|i|u|s|color|size|font|center|left|right|justify|url|list|quote|spoiler)\b[^\]]*\](?!\()/gi,
      "",
    );
}

/**
 * Разбор текста устава для импорта: «Глава 1. Название», дальше статьи «1.1. Текст…». Строки без номера
 * дописываются к предыдущей статье, пустые строки внутри статьи остаются. Разметка форума (BBCode)
 * убирается, «➤ Примечание к п.1.1: …» становится пометкой «Примечание: …», подпись в конце пропускается.
 * Заголовков у статей в таком тексте нет — их добавит редактор.
 */
export function parseCharterText(text: string): ParsedCharter {
  const out: ParsedCharter = { chapters: [], skipped: [] };
  const chapterRe = /^глава\s+(\d{1,3})\s*[.:)\-–—]?\s*(.*)$/i;
  const articleRe = /^(?:#{1,3}\s+)?([*_]*)(\d{1,3}(?:\.\d{1,3}){1,3})\.?([*_]*)\s+(.+)$/;
  const markRe =
    /^([*_]*)(?:➤\s*)?([*_]*)(примечание|пояснение|исключение)(?:\s+\d+)?(?:\s+к\s+пп?\.\s*([^:*]+))?([*_]*):([*_]*)\s*(.*)$/i;
  // «**1.1. Текст**»: оформление, открытое до номера и не закрытое сразу за ним, переходит на текст.
  const carry = (open: string, close: string, body: string) => (open && !close ? open + body : body);
  let signature = false;
  let inMark = false;
  for (const line of stripBbCode(text.replace(/\r\n/g, "\n")).split("\n")) {
    const t = line.trim();
    const chapter = out.chapters.at(-1);
    const last = chapter?.articles.at(-1);
    if (!t) {
      // «Пояснение: места выдачи:» и пустая строка перед перечнем — перечень остаётся в пометке.
      if (last && !signature && !(inMark && last.body.endsWith(":"))) {
        last.body += "\n";
        inMark = false;
      }
      continue;
    }
    if (/^с уважением,/i.test(t)) signature = true;
    if (signature) {
      out.skipped.push(t);
      continue;
    }
    // Глава из Discord: «# **Глава 1. …**».
    const ch = chapterRe.exec(t.replace(/^#{1,3}\s+/, "").replace(/\*\*|__/g, ""));
    if (ch) {
      out.chapters.push({ number: Number(ch[1]), title: ch[2]!.trim() || `Глава ${ch[1]}`, articles: [] });
      inMark = false;
      continue;
    }
    const art = articleRe.exec(t);
    if (art && chapter && Number(art[2]!.split(".")[0]) === chapter.number) {
      chapter.articles.push({
        number: art[2]!,
        title: "",
        body: carry(art[1]!, art[3]!, art[4]!.trim()),
      });
      inMark = false;
      continue;
    }
    if (!last) {
      out.skipped.push(t);
      continue;
    }
    const m = markRe.exec(t);
    if (m) {
      inMark = true;
      const kind = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
      const ref = m[4]?.trim().replace(/\.$/, "");
      // Пометка к другому пункту — ссылка на него остаётся в тексте.
      const rest = m[7]!;
      const body =
        ref && ref !== last.number ? `К п.${ref}: ${rest}` : rest.charAt(0).toUpperCase() + rest.slice(1);
      last.body += `\n${kind}: ${carry(m[1]! + m[2]!, m[5]! + m[6]!, body)}`;
    } else last.body += `\n${line.trimEnd().replace(/^(\s*)➤\s*/, "$1")}`;
  }
  for (const c of out.chapters) for (const a of c.articles) a.body = a.body.replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

/** Текст устава для загрузки: разобран и проверен; строка — что не так. */
export function checkCharterText(raw: unknown): string | ParsedCharter {
  if (typeof raw !== "string" || !raw.trim()) return "Вставьте текст устава.";
  if (raw.length > CHARTER_LIMITS.importText) return "Текст слишком длинный.";
  const parsed = parseCharterText(raw);
  if (!parsed.chapters.length) return "Не нашли ни одной главы: нужны строки вида «Глава 1. Название».";
  const seen = new Set<string>();
  for (const c of parsed.chapters) {
    const chapter = checkChapter(c);
    if (typeof chapter === "string") return `Глава ${c.number}: ${chapter}`;
    if (!c.articles.length) return `В главе ${c.number} нет статей.`;
    for (const key of [`глава ${c.number}`, ...c.articles.map((a) => `статья ${a.number}`)]) {
      if (seen.has(key)) return `Повторяется ${key}.`;
      seen.add(key);
    }
    for (const a of c.articles) {
      const article = checkArticle(a, c.number);
      if (typeof article === "string") return `Статья ${a.number}: ${article}`;
    }
  }
  return parsed;
}

/** Что загрузка сделает с уставом: номера статей. */
export interface CharterDiff {
  added: string[];
  changed: string[];
  removed: string[];
  same: number;
}

export function diffCharter(
  current: readonly { number: string; body: string }[],
  parsed: ParsedCharter,
): CharterDiff {
  const old = new Map(current.map((a) => [a.number, a.body]));
  const next = new Map(parsed.chapters.flatMap((c) => c.articles.map((a) => [a.number, a.body] as const)));
  const numbers = [...next.keys()];
  return {
    added: numbers.filter((n) => !old.has(n)),
    changed: numbers.filter((n) => old.has(n) && old.get(n) !== next.get(n)),
    removed: [...old.keys()].filter((n) => !next.has(n)),
    same: numbers.filter((n) => old.get(n) === next.get(n)).length,
  };
}

// ---------------- Прейскурант ----------------

export const PRICE_LIMITS = {
  categoryTitle: 100,
  title: 200,
  description: 1000,
  /** Сколько позиций выводится на Б1. */
  featured: 5,
  maxPrice: 100_000_000,
} as const;

export interface PriceItemInput {
  categoryId: number;
  title: string;
  description: string;
  price: number;
  featured: boolean;
  imageKey: string | null;
}

export function checkPriceItem(raw: {
  categoryId: unknown;
  title: unknown;
  description: unknown;
  price: unknown;
  featured: unknown;
  imageKey: unknown;
}): string | PriceItemInput {
  const categoryId = Number(raw.categoryId);
  if (!Number.isSafeInteger(categoryId) || categoryId <= 0) return "Выберите категорию.";
  const title = clean(raw.title, PRICE_LIMITS.title);
  if (!title) return `Название — от 1 до ${PRICE_LIMITS.title} знаков.`;
  const description = clean(raw.description ?? "", PRICE_LIMITS.description);
  if (description === null) return `Описание — до ${PRICE_LIMITS.description} знаков.`;
  const price = typeof raw.price === "string" ? Number(raw.price.replace(/[\s$]/g, "")) : Number(raw.price);
  if (!Number.isSafeInteger(price) || price < 0 || price > PRICE_LIMITS.maxPrice)
    return "Цена — целое число долларов, без копеек.";
  const imageKey = raw.imageKey ? String(raw.imageKey) : null;
  if (imageKey && !SITE_MEDIA_KEY.test(imageKey)) return "Картинка не из хранилища сайта.";
  return {
    categoryId,
    title: title.replace(/\s+/g, " "),
    description,
    price,
    featured: raw.featured === true,
    imageKey,
  };
}

/** «$1 500»: разряды через узкий неразрывный пробел. */
export function formatPrice(price: number): string {
  return `$${price.toLocaleString("ru-RU").replace(/\s/g, " ")}`;
}
