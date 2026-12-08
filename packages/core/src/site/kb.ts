import { SITE_MEDIA_KEY } from "./content";
import { codeFences, inlineToPlain, parseInline, parseRich } from "./rich";
import { EMS_DEPARTMENTS, isEmsDepartment } from "./ems-roles";

/**
 * В5 «База знаний EMS» и Г6 «База знаний отдела» (решено 2026-12-04): одна система статей, статья
 * привязана к одному или нескольким разделам — общему (`ems`), отделам, инструкторам (`inst`) и HighStaff (`hs`) — без копий.
 * Кто читает и правит раздел — правила `kb` в `emsCan` (2026-12-08: отдел читает свой раздел).
 * Видео — только ссылки (YouTube встраивается), фото — картинки сайта (`site/…`). Комментариев и
 * счётчиков просмотров нет.
 */

export const KB_SECTIONS = ["ems", ...EMS_DEPARTMENTS, "inst", "hs"] as const;
export type KbSection = (typeof KB_SECTIONS)[number];
export const isKbSection = (v: unknown): v is KbSection =>
  typeof v === "string" && (KB_SECTIONS as readonly string[]).includes(v);

export const KB_SECTION_TITLE: Record<KbSection, string> = {
  ems: "Общая",
  PM: "PM",
  IN: "IN",
  DI: "DI",
  PSID: "PSID",
  HAD: "HAD",
  inst: "Инструкторы",
  hs: "HighStaff",
};

/** Раздел для функции прав: общий — без отдела, инструкторы и HighStaff — отдельный признак. */
export const kbTarget = (s: KbSection) => ({
  object: "kb" as const,
  department: isEmsDepartment(s) ? s : null,
  kbStaff: s === "hs" || s === "inst" ? s : null,
});

/**
 * Статью правит тот, кто правит хотя бы один её раздел; если она есть в общем разделе, у инструкторов или в HighStaff —
 * только тот, кто правит и его.
 */
export function canEditKbArticle(editable: readonly KbSection[], sections: readonly KbSection[]): boolean {
  const guarded = sections.filter((s) => s === "ems" || s === "inst" || s === "hs");
  return guarded.length
    ? guarded.every((s) => editable.includes(s))
    : sections.some((s) => editable.includes(s));
}

/**
 * Категории раздела (№70): список ведёт старший состав отдела, руководство — всех разделов. Лежит в
 * ems_norms (область не длиннее 8 знаков). Категория статьи, которой нет в списке, не показывается.
 */
export const kbCategoryScope = (s: KbSection): string => `KB:${s}`;

export function parseKbCategories(data: string | null | undefined): string[] {
  try {
    const v: unknown = JSON.parse(data ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];
  } catch {
    return [];
  }
}

export interface KbCategoryEdit {
  list: string[];
  /** Переименования: прежнее название → новое. */
  renamed: { from: string; to: string }[];
}

/** Новый список категорий: строки по порядку, `was` — прежнее название строки. Строка — ошибка. */
export function checkKbCategories(raw: unknown, current: readonly string[]): KbCategoryEdit | string {
  if (!Array.isArray(raw)) return "Форма не прочитана.";
  if (raw.length > KB_LIMITS.categories) return `Категорий — не больше ${KB_LIMITS.categories}.`;
  const list: string[] = [];
  const renamed: KbCategoryEdit["renamed"] = [];
  for (const x of raw as unknown[]) {
    const row = (typeof x === "object" && x !== null ? x : {}) as { title?: unknown; was?: unknown };
    const title = clean(row.title);
    if (!title) return "Название категории пустое.";
    if (title.length > KB_LIMITS.category) return `Категория — не больше ${KB_LIMITS.category} знаков.`;
    if (list.some((t) => t.toLowerCase() === title.toLowerCase())) return `Категория «${title}» повторяется.`;
    list.push(title);
    if (typeof row.was === "string" && row.was !== title && current.includes(row.was))
      renamed.push({ from: row.was, to: title });
  }
  return { list, renamed };
}

export const KB_LIMITS = {
  title: 200,
  summary: 500,
  category: 64,
  categories: 30,
  body: 30000,
  related: 10,
  url: 500,
} as const;

export interface KbArticleInput {
  title: string;
  summary: string;
  category: string;
  body: string;
  coverKey: string | null;
  sections: KbSection[];
  related: number[];
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Статья из редактора. Строка — текст ошибки. */
export function checkKbArticle(raw: {
  title: unknown;
  summary: unknown;
  category: unknown;
  body: unknown;
  coverKey: unknown;
  sections: unknown;
  related: unknown;
}): KbArticleInput | string {
  const title = clean(raw.title);
  if (!title || title.length > KB_LIMITS.title) return `Заголовок — от 1 до ${KB_LIMITS.title} знаков.`;
  const summary = clean(raw.summary);
  if (summary.length > KB_LIMITS.summary) return `Кратко — не больше ${KB_LIMITS.summary} знаков.`;
  const category = clean(raw.category);
  if (category.length > KB_LIMITS.category) return `Категория — не больше ${KB_LIMITS.category} знаков.`;
  const body = typeof raw.body === "string" ? raw.body.replace(/\r\n/g, "\n").trim() : "";
  if (body.length > KB_LIMITS.body) return `Текст — не больше ${KB_LIMITS.body} знаков.`;
  const bad = checkKbBody(body);
  if (bad) return bad;
  const coverKey = raw.coverKey === null || raw.coverKey === "" ? null : raw.coverKey;
  if (coverKey !== null && (typeof coverKey !== "string" || !SITE_MEDIA_KEY.test(coverKey)))
    return "Обложка не из хранилища сайта.";
  if (!Array.isArray(raw.sections) || !raw.sections.every(isKbSection)) return "Нет такого раздела.";
  const sections = KB_SECTIONS.filter((s) => (raw.sections as unknown[]).includes(s));
  if (!sections.length) return "Выберите хотя бы один раздел.";
  if (!Array.isArray(raw.related) || !raw.related.every((n) => Number.isSafeInteger(n) && (n as number) > 0))
    return "Связанные статьи указаны неверно.";
  const related = [...new Set(raw.related as number[])];
  if (related.length > KB_LIMITS.related) return `Связанных статей — не больше ${KB_LIMITS.related}.`;
  return { title, summary, category, body, coverKey, sections, related };
}

/**
 * Текст статьи — разметка Discord, как блоки ✎ (`parseRich`), и ещё три вида строк:
 * `## Заголовок`; `![подпись](site/….png)` — картинка; `![подпись](https://…)` — видео
 * (YouTube встраивается, остальное — ссылкой).
 */
export type KbBlock =
  | { type: "heading"; text: string; id: string }
  | { type: "image"; key: string; caption: string }
  | { type: "video"; url: string; embed: string | null; caption: string }
  | { type: "rich"; text: string };

const HEADING = /^##\s+(.+)$/;
const MEDIA = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;

/** Ссылка на встраивание YouTube (без cookies) или null. */
export function youtubeEmbed(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www\.|m\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else id = /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] ?? null;
  }
  return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
}

const isHttp = (url: string) => /^https?:\/\/[^\s]+$/i.test(url) && url.length <= KB_LIMITS.url;

/** Ошибка в картинках и видео текста или null. */
export function checkKbBody(body: string): string | null {
  for (const line of body.split("\n")) {
    const m = MEDIA.exec(line.trim());
    if (!m) continue;
    const src = m[2]!;
    if (src.startsWith("site/")) {
      if (!SITE_MEDIA_KEY.test(src)) return "Картинка не из хранилища сайта.";
    } else if (!isHttp(src)) return `Видео — ссылка http(s) до ${KB_LIMITS.url} знаков.`;
  }
  return null;
}

/** Якорь заголовка для оглавления. */
const anchor = (text: string, i: number) =>
  `h-${i}-${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)}`;

export function parseKbBody(body: string): KbBlock[] {
  const blocks: KbBlock[] = [];
  let buf: string[] = [];
  let headings = 0;
  const flush = () => {
    const text = buf.join("\n").trim();
    if (parseRich(text).length) blocks.push({ type: "rich", text });
    buf = [];
  };
  const src = body.replace(/\r\n/g, "\n");
  // Внутри ```кода``` заголовков и картинок нет.
  const code = codeFences(src);
  let pos = 0;
  for (const line of src.split("\n")) {
    const start = pos;
    pos += line.length + 1;
    if (code.some((f) => start > f.start && start < f.end)) {
      buf.push(line);
      continue;
    }
    const t = line.trim();
    const h = HEADING.exec(t);
    const m = MEDIA.exec(t);
    if (h) {
      flush();
      const text = inlineToPlain(parseInline(h[1]!.trim()));
      blocks.push({ type: "heading", text, id: anchor(text, ++headings) });
    } else if (m && m[2]!.startsWith("site/") && SITE_MEDIA_KEY.test(m[2]!)) {
      flush();
      blocks.push({ type: "image", key: m[2]!, caption: m[1]!.trim() });
    } else if (m && isHttp(m[2]!)) {
      flush();
      blocks.push({ type: "video", url: m[2]!, embed: youtubeEmbed(m[2]!), caption: m[1]!.trim() });
    } else buf.push(line);
  }
  flush();
  return blocks;
}

/** Текст статьи без разметки: для поиска. */
export function kbPlainText(body: string): string {
  return body
    .replace(/^##\s+/gm, "")
    .replace(/^!\[([^\]]*)\]\([^)]*\)$/gm, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_~|`]/g, "");
}
