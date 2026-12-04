import type { SiteBlock } from "@shelby/core/site";

/**
 * Страница с блоками контента (режим ✎): адрес и блоки по умолчанию. Вид блока по умолчанию задаёт, что
 * можно сохранить под этим ключом; ключ не из списка сохранить нельзя.
 */
export interface PageContentDef {
  page: string;
  blocks: Record<string, SiteBlock>;
}

/** Блок, как его видит страница: значение (сохранённое или по умолчанию) и версия (0 — не сохраняли). */
export interface LoadedBlock {
  value: SiteBlock;
  version: number;
}

export type LoadedBlocks = Record<string, LoadedBlock>;

export const text = (t: string): SiteBlock => ({ kind: "text", text: t });
export const rich = (t: string): SiteBlock => ({ kind: "rich", text: t });
export const link = (label: string, href: string): SiteBlock => ({ kind: "link", label, href });
export const image = (alt = ""): SiteBlock => ({ kind: "image", src: null, alt });
export const faq = (items: { q: string; a: string }[] = []): SiteBlock => ({ kind: "faq", items });
