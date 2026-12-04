/**
 * Б3 «Официальные документы EMS» (решено 2026-12-04): загрузка PDF, DOCX и картинок до 20 МБ в бакет под
 * `docs/`, черновик → публикация без согласования, ветка версий файла. Шаблоны документов — после
 * образцов (Q14): не выдумываем.
 */

export const DOC_FILES = {
  types: {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  } as Record<string, string>,
  maxBytes: 20 * 1024 * 1024,
  label: "PDF, DOCX или картинка (JPEG, PNG, WebP) до 20 МБ",
  accept: ".pdf,.docx,image/jpeg,image/png,image/webp",
} as const;

/** Ключ файла документа в бакете: `docs/<24 hex>.<расширение>`. */
export const DOC_FILE_KEY = /^docs\/[a-f0-9]{24}\.(pdf|docx|jpg|png|webp)$/;

export const DOC_LIMITS = { title: 200, description: 2000, category: 64, note: 500, fileName: 200 } as const;

export const DOC_STATUSES = ["draft", "published"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

export type DocFileKind = "pdf" | "docx" | "image";

export function docFileKind(mime: string): DocFileKind {
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  return "docx";
}

export interface DocMeta {
  title: string;
  description: string;
  category: string;
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Название, описание, категория. Строка — текст ошибки. */
export function checkDocMeta(raw: {
  title: unknown;
  description: unknown;
  category: unknown;
}): DocMeta | string {
  const title = clean(raw.title);
  if (!title || title.length > DOC_LIMITS.title) return `Название — от 1 до ${DOC_LIMITS.title} знаков.`;
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (description.length > DOC_LIMITS.description)
    return `Описание — не больше ${DOC_LIMITS.description} знаков.`;
  const category = clean(raw.category);
  if (category.length > DOC_LIMITS.category) return `Категория — не больше ${DOC_LIMITS.category} знаков.`;
  return { title, description, category };
}

/** Имя файла для скачивания: без путей и управляющих символов. */
export function cleanFileName(v: unknown, ext: string): string {
  const base = (typeof v === "string" ? v : "")
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex -- убираем управляющие символы из имени файла
    .replace(/[\u0000-\u001f"<>|*?:]/g, "")
    .trim();
  const name = base || `document.${ext}`;
  return name.length > DOC_LIMITS.fileName
    ? `${name.slice(0, DOC_LIMITS.fileName - ext.length - 1)}.${ext}`
    : name;
}
