/**
 * Блоки контента для режима ✎ (§13): что техадминистратор правит на странице и в каком виде хранится.
 *
 * Оформление текста — простой набор (решено 2026-12-04): абзацы, **жирный**, *курсив*, [ссылки](адрес)
 * и списки «- пункт». Без цвета и размеров: оформление — по дизайн-системе. Текст разбирается в дерево
 * и рисуется элементами React, HTML из базы на страницу не попадает.
 */

// ---------------- Блоки ----------------

/** Строка: заголовок, подпись кнопки. */
export interface TextBlock {
  kind: "text";
  text: string;
}
/** Текст с оформлением (см. выше). */
export interface RichBlock {
  kind: "rich";
  text: string;
}
/** Ссылка: подпись и адрес (свой путь `/…` или https://). Пустой адрес — ссылка не показывается. */
export interface LinkBlock {
  kind: "link";
  label: string;
  href: string;
}
/** Картинка из хранилища сайта (`site/…` в бакете) или без картинки. */
export interface ImageBlock {
  kind: "image";
  src: string | null;
  alt: string;
}
/** Вопросы и ответы (А3): ответ — текст с оформлением. */
export interface FaqBlock {
  kind: "faq";
  items: { q: string; a: string }[];
}

export type SiteBlock = TextBlock | RichBlock | LinkBlock | ImageBlock | FaqBlock;
export type SiteBlockKind = SiteBlock["kind"];

export const CONTENT_LIMITS = {
  text: 200,
  rich: 8000,
  label: 100,
  href: 500,
  alt: 200,
  faqItems: 60,
  question: 300,
} as const;

/** Адрес ссылки: свой путь сайта (`/…`, не `//`), https/http или Discord-приглашение. */
export function isSafeHref(href: string): boolean {
  if (href.startsWith("/")) return !href.startsWith("//") && !href.startsWith("/\\");
  return /^https?:\/\/[^\s]+$/i.test(href);
}

/** Ключ картинки в бакете: `site/<имя>.<png|jpg|webp>`. */
export const SITE_MEDIA_KEY = /^site\/[a-z0-9-]{8,64}\.(png|jpe?g|webp)$/;

const str = (v: unknown) => (typeof v === "string" ? v : null);

/**
 * Проверить блок из формы или базы: тот же вид, что у блока по умолчанию, и лимиты.
 * Возвращает чистый блок или текст ошибки.
 */
export function parseSiteBlock(value: unknown, kind: SiteBlockKind): SiteBlock | string {
  if (!value || typeof value !== "object") return "Пустой блок.";
  const v = value as Record<string, unknown>;
  if (v.kind !== kind) return "Не тот вид блока.";
  switch (kind) {
    case "text":
    case "rich": {
      const text = str(v.text);
      if (text === null) return "Нет текста.";
      const max = kind === "text" ? CONTENT_LIMITS.text : CONTENT_LIMITS.rich;
      if (text.length > max) return `Текст длиннее ${max} знаков.`;
      return { kind, text: kind === "text" ? text.replace(/\s+/g, " ").trim() : text.replace(/\r\n/g, "\n") };
    }
    case "link": {
      const label = str(v.label)?.trim();
      const href = str(v.href)?.trim();
      if (label == null || href == null) return "Нет подписи или адреса.";
      if (label.length > CONTENT_LIMITS.label) return "Подпись слишком длинная.";
      if (href.length > CONTENT_LIMITS.href) return "Адрес слишком длинный.";
      if (href && !isSafeHref(href)) return "Адрес — путь сайта (/…) или ссылка https://.";
      return { kind, label, href };
    }
    case "image": {
      const src = v.src === null ? null : str(v.src);
      const alt = str(v.alt)?.trim() ?? "";
      if (src !== null && !SITE_MEDIA_KEY.test(src)) return "Картинка не из хранилища сайта.";
      if (alt.length > CONTENT_LIMITS.alt) return "Описание картинки слишком длинное.";
      return { kind, src, alt };
    }
    case "faq": {
      if (!Array.isArray(v.items)) return "Нет вопросов.";
      if (v.items.length > CONTENT_LIMITS.faqItems) return `Не больше ${CONTENT_LIMITS.faqItems} вопросов.`;
      const items: { q: string; a: string }[] = [];
      for (const raw of v.items as unknown[]) {
        const it = (raw ?? {}) as Record<string, unknown>;
        const q = str(it.q)?.trim();
        const a = str(it.a);
        if (q == null || a == null) return "Вопрос без текста или ответа.";
        if (q.length > CONTENT_LIMITS.question) return "Вопрос слишком длинный.";
        if (a.length > CONTENT_LIMITS.rich) return "Ответ слишком длинный.";
        if (q || a.trim()) items.push({ q, a: a.replace(/\r\n/g, "\n") });
      }
      return { kind, items };
    }
  }
}

// ---------------- Текст с оформлением ----------------

export type RichInline =
  | { type: "text"; text: string }
  | { type: "strong"; children: RichInline[] }
  | { type: "em"; children: RichInline[] }
  | { type: "link"; href: string; children: RichInline[] };

export type RichNode = { type: "p"; children: RichInline[] } | { type: "ul"; items: RichInline[][] };

/** Строка → куски: **жирный**, *курсив*, [текст](адрес). Небезопасный адрес остаётся текстом. */
export function parseInline(src: string): RichInline[] {
  const out: RichInline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ type: "text", text: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    if (src.startsWith("**", i)) {
      const end = src.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push({ type: "strong", children: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (src[i] === "*" && src[i + 1] !== "*" && src[i + 1] !== " ") {
      const end = src.indexOf("*", i + 1);
      if (end > i + 1 && src[end - 1] !== " ") {
        flush();
        out.push({ type: "em", children: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (src[i] === "[") {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m && isSafeHref(m[2]!)) {
        flush();
        out.push({ type: "link", href: m[2]!, children: parseInline(m[1]!) });
        i += m[0].length;
        continue;
      }
    }
    buf += src[i];
    i += 1;
  }
  flush();
  return out;
}

/** Текст → абзацы и списки. Абзацы — через пустую строку, перенос внутри абзаца сохраняется. */
export function parseRich(src: string): RichNode[] {
  const nodes: RichNode[] = [];
  for (const chunk of src.replace(/\r\n/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").filter((l) => l.trim());
    if (!lines.length) continue;
    let para: string[] = [];
    let list: string[] = [];
    const endPara = () => {
      if (para.length) nodes.push({ type: "p", children: parseInline(para.join("\n")) });
      para = [];
    };
    const endList = () => {
      if (list.length) nodes.push({ type: "ul", items: list.map(parseInline) });
      list = [];
    };
    for (const line of lines) {
      const item = /^\s*[-•]\s+(.*)$/.exec(line);
      if (item) {
        endPara();
        list.push(item[1]!);
      } else {
        endList();
        para.push(line.trim());
      }
    }
    endPara();
    endList();
  }
  return nodes;
}

/** Текст без оформления: для поиска по помощи и подписей. */
export function richToPlain(src: string): string {
  const walk = (xs: RichInline[]): string =>
    xs.map((x) => (x.type === "text" ? x.text : walk(x.children))).join("");
  return parseRich(src)
    .map((n) => (n.type === "p" ? walk(n.children) : n.items.map(walk).join("\n")))
    .join("\n");
}
