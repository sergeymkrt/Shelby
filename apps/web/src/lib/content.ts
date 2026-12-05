import "server-only";

import { parseSiteBlock } from "@shelby/core/site";
import { getPageContent } from "@shelby/db/site";
import type { LoadedBlocks, PageContentDef } from "@/content/types";
import { getDb } from "./db";
import { missingEnv } from "./env";
import { mediaEnabled } from "./media";
import { contentEditor } from "./content-editors";
import { getViewer } from "./viewer";

export interface PageContent {
  page: string;
  blocks: LoadedBlocks;
  /** Показывать ✎: техадминистратор или редактор страницы (contentEditor). */
  canEdit: boolean;
  /** Загрузка картинок: настроено хранилище. */
  media: boolean;
}

/**
 * Блоки страницы: сохранённые через ✎, где они есть и корректны, иначе — по умолчанию.
 * Без базы (не настроен вход) — только тексты по умолчанию.
 */
export async function loadPageContent(def: PageContentDef): Promise<PageContent> {
  const viewer = await getViewer();
  const stored = missingEnv().length ? new Map() : await getPageContent(getDb(), def.page);
  const blocks: LoadedBlocks = {};
  for (const [key, fallback] of Object.entries(def.blocks)) {
    const saved = stored.get(key);
    const parsed = saved ? parseSiteBlock(saved.value, fallback.kind) : null;
    blocks[key] =
      parsed && typeof parsed !== "string"
        ? { value: parsed, version: saved!.version }
        : { value: fallback, version: saved?.version ?? 0 };
  }
  return {
    page: def.page,
    blocks,
    canEdit: viewer.access.admin || (await contentEditor(viewer, def.page)),
    media: mediaEnabled(),
  };
}
