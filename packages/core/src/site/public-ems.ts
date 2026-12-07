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

/**
 * Разбор текста устава для импорта: «Глава 1. Название», дальше статьи «1.1. Текст…». Строки без номера
 * дописываются к предыдущей статье. Заголовков у статей в таком тексте нет — их добавит редактор.
 */
export function parseCharterText(text: string): ParsedCharter {
  const out: ParsedCharter = { chapters: [], skipped: [] };
  const chapterRe = /^\s*глава\s+(\d{1,3})\s*[.:)\-–—]?\s*(.*)$/i;
  const articleRe = /^\s*(\d{1,3}(?:\.\d{1,3}){1,3})\.?\s+(.+)$/;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    const ch = chapterRe.exec(t);
    if (ch) {
      out.chapters.push({ number: Number(ch[1]), title: ch[2]!.trim() || `Глава ${ch[1]}`, articles: [] });
      continue;
    }
    const chapter = out.chapters.at(-1);
    const art = articleRe.exec(t);
    if (art && chapter && Number(art[1]!.split(".")[0]) === chapter.number) {
      chapter.articles.push({ number: art[1]!, title: "", body: art[2]!.trim() });
      continue;
    }
    const last = chapter?.articles.at(-1);
    if (last) last.body += `\n${t}`;
    else out.skipped.push(t);
  }
  return out;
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
