/**
 * Шаблоны документов (№92): лист А4, на котором как угодно стоят картинки, надписи и поля. По шаблону
 * заполняют поля — получается картинка листа, она становится черновиком документа (Б3).
 * Координаты и размеры — миллиметры листа, порядок списка — порядок слоёв.
 */
import { DOC_FILE_KEY } from "./docs";

export const A4 = { w: 210, h: 297 } as const;

export const TEMPLATE_LIMITS = { title: 200, items: 100, label: 100, text: 2000, value: 3000 } as const;
export const TEMPLATE_FONT = { min: 2, max: 40, normal: 4.5 } as const;
const MIN_SIZE = 3;

export const TEMPLATE_FIELD_KINDS = ["text", "long", "date", "image"] as const;
export type TemplateFieldKind = (typeof TEMPLATE_FIELD_KINDS)[number];
export const TEMPLATE_FIELD_TITLE: Record<TemplateFieldKind, string> = {
  text: "Строка",
  long: "Большой текст",
  date: "Дата",
  image: "Картинка",
};

interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TemplateTextStyle {
  /** Высота шрифта, мм. */
  size: number;
  align: "left" | "center" | "right";
  bold: boolean;
  serif: boolean;
  /** #rrggbb */
  color: string;
}

export type TemplateImage = Box & { type: "image"; key: string };
export type TemplateText = Box & TemplateTextStyle & { type: "text"; text: string };
export type TemplateField = Box &
  TemplateTextStyle & { type: "field"; kind: TemplateFieldKind; label: string; required: boolean };
export type TemplateItem = TemplateImage | TemplateText | TemplateField;

export interface DocTemplate {
  title: string;
  items: TemplateItem[];
}

const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
};

/** Рамка целиком на листе. */
export function fitBox<T extends { x: number; y: number; w: number; h: number }>(b: T): T {
  const w = num(b.w, MIN_SIZE, A4.w, 50);
  const h = num(b.h, MIN_SIZE, A4.h, 10);
  return { ...b, w, h, x: num(b.x, 0, A4.w - w, 0), y: num(b.y, 0, A4.h - h, 0) };
}

/** Картинка бакета, которую можно поставить на лист. */
export const isTemplateImageKey = (v: unknown): v is string =>
  typeof v === "string" && DOC_FILE_KEY.test(v) && /\.(jpg|png|webp)$/.test(v);

/** Проверка шаблона: что пришло из редактора и что лежит в базе. Строка — текст ошибки. */
export function checkDocTemplate(raw: unknown): DocTemplate | string {
  if (typeof raw !== "object" || raw === null) return "Шаблон не прочитан.";
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.replace(/\s+/g, " ").trim() : "";
  if (!title || title.length > TEMPLATE_LIMITS.title)
    return `Название — от 1 до ${TEMPLATE_LIMITS.title} знаков.`;
  if (!Array.isArray(r.items)) return "Шаблон не прочитан.";
  if (r.items.length > TEMPLATE_LIMITS.items)
    return `На листе — не больше ${TEMPLATE_LIMITS.items} элементов.`;
  const items: TemplateItem[] = [];
  const ids = new Set<string>();
  for (const x of r.items as unknown[]) {
    if (typeof x !== "object" || x === null) return "Шаблон не прочитан.";
    const i = x as Record<string, unknown>;
    const id = typeof i.id === "string" && /^[a-z0-9]{1,16}$/.test(i.id) ? i.id : null;
    if (!id || ids.has(id)) return "Шаблон не прочитан.";
    ids.add(id);
    const box = fitBox({ id, x: i.x as number, y: i.y as number, w: i.w as number, h: i.h as number });
    if (i.type === "image") {
      if (!isTemplateImageKey(i.key)) return "Картинка не загружена: поставьте её заново.";
      items.push({ ...box, type: "image", key: i.key });
      continue;
    }
    const style: TemplateTextStyle = {
      size: num(i.size, TEMPLATE_FONT.min, TEMPLATE_FONT.max, TEMPLATE_FONT.normal),
      align: i.align === "center" || i.align === "right" ? i.align : "left",
      bold: i.bold === true,
      serif: i.serif === true,
      color: typeof i.color === "string" && /^#[0-9a-f]{6}$/i.test(i.color) ? i.color : "#000000",
    };
    if (i.type === "text") {
      const text = typeof i.text === "string" ? i.text.trim() : "";
      if (!text) return "Есть пустая надпись: впишите текст или удалите её.";
      if (text.length > TEMPLATE_LIMITS.text) return `Надпись — не больше ${TEMPLATE_LIMITS.text} знаков.`;
      items.push({ ...box, ...style, type: "text", text });
    } else if (i.type === "field") {
      const kind = TEMPLATE_FIELD_KINDS.find((k) => k === i.kind);
      const label = typeof i.label === "string" ? i.label.trim() : "";
      if (!kind) return "Шаблон не прочитан.";
      if (!label || label.length > TEMPLATE_LIMITS.label)
        return `У каждого поля — название до ${TEMPLATE_LIMITS.label} знаков.`;
      items.push({ ...box, ...style, type: "field", kind, label, required: i.required === true });
    } else return "Шаблон не прочитан.";
  }
  return { title, items };
}

/** Поля для заполнения — сверху вниз, слева направо, как их видно на листе. */
export const templateFields = (items: readonly TemplateItem[]): TemplateField[] =>
  items
    .filter((i): i is TemplateField => i.type === "field")
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));

/** Переносы по ширине; слово длиннее строки режется. measure — ширина текста. */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    let cur = "";
    for (let word of line.split(" ")) {
      const next = cur ? `${cur} ${word}` : word;
      if (measure(next) <= width) {
        cur = next;
        continue;
      }
      if (cur) out.push(cur);
      while (word.length > 1 && measure(word) > width) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > width) n--;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      cur = word;
    }
    out.push(cur);
  }
  return out;
}
