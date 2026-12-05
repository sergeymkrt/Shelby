"use server";

import { canOpen, parseSiteBlock, type SiteBlock } from "@shelby/core/site";
import { type BlockChange, savePageContent } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { CONTENT_PAGES } from "@/content/pages";
import { contentEditor } from "./content-editors";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export type SaveContentResult =
  { ok: true; versions: Record<string, number> } | { ok: false; message: string; conflicts?: string[] };

/**
 * «Сохранить изменения» режима ✎: пакет правок одной страницы одной транзакцией.
 * Техадминистратор или редактор страницы (contentEditor); ключ и вид блока — из описания страницы.
 */
export async function saveContent(
  page: string,
  changes: { key: string; value: SiteBlock; version: number }[],
): Promise<SaveContentResult> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") && !(await contentEditor(viewer, page)))
    return { ok: false, message: "Править эту страницу вы не можете." };
  const def = CONTENT_PAGES[page];
  if (!def) return { ok: false, message: "У этой страницы нет блоков для правки." };
  if (!changes.length) return { ok: true, versions: {} };

  const clean: BlockChange[] = [];
  for (const c of changes) {
    const fallback = def.blocks[c.key];
    if (!fallback) return { ok: false, message: `Нет блока «${c.key}».` };
    const value = parseSiteBlock(c.value, fallback.kind);
    if (typeof value === "string") return { ok: false, message: `${c.key}: ${value}` };
    if (!Number.isInteger(c.version) || c.version < 0)
      return { ok: false, message: "Неверная версия блока." };
    clean.push({ key: c.key, value, version: c.version });
  }

  const result = await savePageContent(getDb(), page, clean, viewer.discordId);
  if (!result.ok)
    return {
      ok: false,
      conflicts: result.conflicts,
      message:
        "Кто-то уже изменил эту страницу. Скопируйте свои правки, обновите страницу и внесите их снова.",
    };
  revalidatePath(page);
  return { ok: true, versions: result.versions };
}
