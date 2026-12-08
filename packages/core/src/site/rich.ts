import { isSafeHref } from "./content";

/**
 * Текст с оформлением — разметка Discord: скопированное из Discord сообщение выглядит на сайте так же.
 * В базе хранится сам текст, разметка разбирается при показе; что не похоже на разметку, остаётся как есть.
 */

export type RichInline =
  | { type: "text"; text: string }
  | { type: "strong" | "em" | "underline" | "strike" | "spoiler"; children: RichInline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: RichInline[] }
  | { type: "mention"; kind: RichMentionKind; id: string }
  | { type: "emoji"; name: string; id: string; animated: boolean }
  | { type: "time"; unix: number; style: string };

export type RichMentionKind = "user" | "role" | "channel";

/** Пункт списка: n — номер у нумерованного, sub — вложенные списки. */
export interface RichItem {
  children: RichInline[];
  n?: number;
  sub?: RichNode[];
}

export type RichNode =
  | { type: "p"; children: RichInline[] }
  | { type: "small"; children: RichInline[] }
  | { type: "heading"; level: 1 | 2 | 3; children: RichInline[] }
  | { type: "ul"; items: RichItem[] }
  | { type: "ol"; items: RichItem[] }
  | { type: "quote"; nodes: RichNode[] }
  | { type: "code"; text: string };

/** Упоминание без имени: гостю и пока имя не нашлось. */
export const RICH_MENTION_TITLE: Record<RichMentionKind, string> = {
  user: "@участник",
  role: "@роль",
  channel: "#канал",
};

const MAX_DEPTH = 10;
const ESCAPE = /\\([!-/:-@[-`{-~])/y;
const TICKS = /`+/y;
const ANGLE =
  /<(?:(https?:\/\/[^\s<>]+)|@(&|!)?(\d{15,20})|#(\d{15,20})|(a?):(\w{2,32}):(\d{15,20})|t:(-?\d{1,12})(?::([tTdDfFR]))?|\/([^:<>\n]{1,100}):\d{15,20})>/y;
const LINK = /\[([^\]]{1,1000})\]\(<?([^)\s>]+)>?(?:\s+"[^"\n]*")?\)/y;
const URL_RE = /https?:\/\/[^\s<]*[^\s<.,:;!?"'»\])*_~|]/iy;
/** Четыре и больше подряд — не разметка, а линейка или пропуск «____». */
const RUN = /\*{4,}|_{4,}|~{3,}|\|{3,}/y;
/** Длина куска ограничена, чтобы мусор из тысяч звёздочек не разбирался секундами. */
const SPANS: [RegExp, "strong" | "underline" | "strike" | "spoiler" | "em"][] = [
  [/\*\*((?:\\[\s\S]|[^\\]){1,4000}?)\*\*(?!\*)/y, "strong"],
  [/__((?:\\[\s\S]|[^\\]){1,4000}?)__(?!_)/y, "underline"],
  [/~~((?:\\[\s\S]|[^\\]){1,4000}?)~~/y, "strike"],
  [/\|\|((?:\\[\s\S]|[^\\]){1,4000}?)\|\|/y, "spoiler"],
  [/\*(?=\S)((?:\\[\s\S]|\*\*|\s+(?:[^*\s\\]|\*\*)|[^\s*\\]){1,4000}?)\*(?!\*)/y, "em"],
  [/(?<![\p{L}\p{N}_])_((?:\\[\s\S]|__|[^\\_]){1,4000}?)_(?![\p{L}\p{N}_])/uy, "em"],
];

const at = (re: RegExp, src: string, i: number) => {
  re.lastIndex = i;
  return re.exec(src);
};

/** Где серия ровно из n кавычек; −1 — такой нет. */
function closeTicks(src: string, from: number, n: number): number {
  const re = /`+/g;
  re.lastIndex = from;
  for (let m = re.exec(src); m; m = re.exec(src)) if (m[0].length === n) return m.index;
  return -1;
}

/** Есть что показывать: не только пробелы и знаки разметки. */
const meaningful = (s: string) => /[^\s*_~|]/.test(s);

/** Строка → куски с оформлением. Небезопасный адрес ссылки и незакрытая разметка остаются текстом. */
export function parseInline(src: string, inLink = false, depth = 0): RichInline[] {
  const out: RichInline[] = [];
  if (depth > MAX_DEPTH) return src ? [{ type: "text", text: src }] : out;
  let buf = "";
  const push = (node: RichInline) => {
    if (buf) out.push({ type: "text", text: buf });
    buf = "";
    out.push(node);
  };
  let i = 0;
  next: while (i < src.length) {
    const c = src[i]!;
    let m: RegExpExecArray | null;
    if (c === "\\" && (m = at(ESCAPE, src, i))) {
      buf += m[1];
      i += 2;
      continue;
    }
    if (c === "`") {
      // Код закрывает ровно столько же кавычек; не закрыт — вся серия остаётся текстом.
      const ticks = at(TICKS, src, i)![0];
      const end = closeTicks(src, i + ticks.length, ticks.length);
      if (end < 0) buf += ticks;
      else push({ type: "code", text: src.slice(i + ticks.length, end).trim() });
      i = end < 0 ? i + ticks.length : end + ticks.length;
      continue;
    }
    if (c === "<" && (m = at(ANGLE, src, i))) {
      const [all, url, sign, member, channel, animated, emoji, emojiId, unix, style, command] = m;
      if (url) {
        if (inLink) buf += url;
        else push({ type: "link", href: url, children: [{ type: "text", text: url }] });
      } else if (member) push({ type: "mention", kind: sign === "&" ? "role" : "user", id: member });
      else if (channel) push({ type: "mention", kind: "channel", id: channel });
      else if (emoji) push({ type: "emoji", name: emoji, id: emojiId!, animated: animated === "a" });
      else if (unix) push({ type: "time", unix: Number(unix), style: style ?? "f" });
      else buf += `/${command}`;
      i += all.length;
      continue;
    }
    if (c === "[" && !inLink && (m = at(LINK, src, i)) && isSafeHref(m[2]!)) {
      push({ type: "link", href: m[2]!, children: parseInline(m[1]!, true, depth + 1) });
      i += m[0].length;
      continue;
    }
    if ((c === "h" || c === "H") && !inLink && (m = at(URL_RE, src, i))) {
      push({ type: "link", href: m[0], children: [{ type: "text", text: m[0] }] });
      i += m[0].length;
      continue;
    }
    if (c === "*" || c === "_" || c === "~" || c === "|") {
      if ((m = at(RUN, src, i))) {
        buf += m[0];
        i += m[0].length;
        continue;
      }
      for (const [re, type] of SPANS) {
        m = at(re, src, i);
        if (!m || !meaningful(m[1]!)) continue;
        push({ type, children: parseInline(m[1]!, inLink, depth + 1) });
        i += m[0].length;
        continue next;
      }
    }
    buf += c;
    i += 1;
  }
  if (buf) out.push({ type: "text", text: buf });
  return out;
}

/** Абзацы — через пустую строку; оформление, открытое в одном абзаце и закрытое в другом, не рвётся. */
function paragraphs(text: string): RichNode[] {
  const out: RichInline[][] = [[]];
  for (const node of parseInline(text)) {
    if (node.type !== "text") {
      out.at(-1)!.push(node);
      continue;
    }
    node.text.split(/\n\s*\n/).forEach((part, i) => {
      if (i) out.push([]);
      if (part) out.at(-1)!.push({ type: "text", text: part });
    });
  }
  return out
    .filter((p) => p.some((x) => x.type !== "text" || x.text.trim()))
    .map((children) => ({ type: "p", children }));
}

const ITEM = /^(\s*)(?:[-*•]|(\d{1,3})\.)\s+(\S.*)$/;

/** Строки подряд идущих пунктов → списки, вложенные — по отступу. */
function parseList(lines: { indent: number; n?: number; text: string }[], depth = 0): RichNode[] {
  const out: RichNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    let end = i + 1;
    while (end < lines.length && lines[end]!.indent > line.indent) end += 1;
    const sub = lines.slice(i + 1, end);
    const item: RichItem = { children: parseInline(line.text) };
    if (line.n !== undefined) item.n = line.n;
    // Глубже MAX_DEPTH вложенность не растёт: пункты остаются одним списком.
    if (sub.length)
      item.sub = parseList(depth < MAX_DEPTH ? sub : sub.map((x) => ({ ...x, indent: 0 })), depth + 1);
    const type = line.n === undefined ? "ul" : "ol";
    const last = out.at(-1);
    if (last && last.type === type) (last as { items: RichItem[] }).items.push(item);
    else out.push({ type, items: [item] });
    i = end;
  }
  return out;
}

function parseBlocks(src: string, inQuote: boolean): RichNode[] {
  const nodes: RichNode[] = [];
  let para: string[] = [];
  let list: { indent: number; n?: number; text: string }[] = [];
  let quote: string[] = [];
  const flush = () => {
    if (para.length) nodes.push(...paragraphs(para.join("\n").trimEnd()));
    if (list.length) nodes.push(...parseList(list));
    if (quote.length) nodes.push({ type: "quote", nodes: parseBlocks(quote.join("\n"), true) });
    para = [];
    list = [];
    quote = [];
  };
  const lines = src.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let m: RegExpExecArray | null;
    if (!inQuote && (m = /^\s*>>> ?(.*)$/.exec(line)) && (m[1] || i + 1 < lines.length)) {
      flush();
      nodes.push({ type: "quote", nodes: parseBlocks([m[1]!, ...lines.slice(i + 1)].join("\n"), true) });
      break;
    }
    // Пустая «>» — цитата, только если рядом уже цитата.
    if (!inQuote && ((m = /^\s*> (.*)$/.exec(line)) || (quote.length && (m = /^\s*>()$/.exec(line))))) {
      if (!quote.length) flush();
      quote.push(m[1]!);
      continue;
    }
    if (quote.length) flush();
    if ((m = /^\s*(#{1,3})\s+(\S.*)$/.exec(line))) {
      flush();
      nodes.push({ type: "heading", level: m[1]!.length as 1 | 2 | 3, children: parseInline(m[2]!.trim()) });
    } else if ((m = /^\s*-#\s+(\S.*)$/.exec(line))) {
      flush();
      nodes.push({ type: "small", children: parseInline(m[1]!.trim()) });
    } else if ((m = ITEM.exec(line))) {
      if (!list.length) flush();
      const item = { indent: m[1]!.length, text: m[3]!.trim() };
      list.push(m[2] === undefined ? item : { ...item, n: Number(m[2]) });
    } else if (list.length && /^\s{2,}\S/.test(line)) list.at(-1)!.text += `\n${line.trim()}`;
    else {
      if (list.length) flush();
      // Пустые строки хранит только абзац: они делят его на части.
      if (line.trim() || para.length) para.push(line.trim());
    }
  }
  flush();
  return nodes;
}

/** Блоки ```кода```: где начинается и кончается. Пустой блок и незакрытый — не блок. */
export function codeFences(src: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  let from = 0;
  for (;;) {
    const start = src.indexOf("```", from);
    const close = start < 0 ? -1 : src.indexOf("```", start + 3);
    if (close < 0) return out;
    const text = src
      .slice(start + 3, close)
      .replace(/^[\w+.#-]+\n/, "")
      .replace(/^\n+/, "")
      .trimEnd();
    if (text) out.push({ start, end: close + 3, text });
    from = close + 3;
  }
}

/** Текст → абзацы, заголовки, списки, цитаты, блоки кода. Перенос строки внутри абзаца сохраняется. */
export function parseRich(text: string): RichNode[] {
  const src = text.replace(/\r\n/g, "\n");
  const nodes: RichNode[] = [];
  let from = 0;
  for (const f of codeFences(src)) {
    nodes.push(...parseBlocks(src.slice(from, f.start), false), { type: "code", text: f.text });
    from = f.end;
  }
  nodes.push(...parseBlocks(src.slice(from), false));
  return nodes;
}

/** Куски строки без оформления. */
export function inlineToPlain(xs: readonly RichInline[]): string {
  return xs
    .map((x) => {
      switch (x.type) {
        case "text":
        case "code":
          return x.text;
        case "mention":
          return RICH_MENTION_TITLE[x.kind];
        case "emoji":
          return `:${x.name}:`;
        case "time":
          return formatRichTime(x.unix, x.style);
        default:
          return inlineToPlain(x.children);
      }
    })
    .join("");
}

/** Текст без оформления: для поиска, подписей и коротких выдержек. */
export function richToPlain(src: string): string {
  const item = (it: RichItem): string =>
    [
      `${it.n === undefined ? "" : `${it.n}. `}${inlineToPlain(it.children)}`,
      ...(it.sub ?? []).map(plain),
    ].join("\n");
  const plain = (n: RichNode): string => {
    if (n.type === "ul" || n.type === "ol") return n.items.map(item).join("\n");
    if (n.type === "quote") return n.nodes.map(plain).join("\n");
    if (n.type === "code") return n.text;
    return inlineToPlain(n.children);
  };
  return parseRich(src).map(plain).join("\n");
}

const TIME_STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  t: { timeStyle: "short" },
  T: { timeStyle: "medium" },
  d: { dateStyle: "short" },
  D: { dateStyle: "long" },
  F: { dateStyle: "full", timeStyle: "short" },
};

/** Отметка времени Discord `<t:…>` — по Москве, как всё время на сайте. */
export function formatRichTime(unix: number, style: string): string {
  const date = new Date(unix * 1000);
  if (Number.isNaN(date.getTime())) return String(unix);
  const opts = TIME_STYLES[style] ?? { dateStyle: "long", timeStyle: "short" };
  const s = new Intl.DateTimeFormat("ru-RU", { ...opts, timeZone: "Europe/Moscow" }).format(date);
  return opts.timeStyle ? `${s} МСК` : s;
}
