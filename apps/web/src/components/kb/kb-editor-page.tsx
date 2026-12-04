import { KB_DEFAULT_CATEGORIES, type KbSection } from "@shelby/core/site";
import { listEmsKbArticles, listEmsKbTitles } from "@shelby/db/site";
import { getDb } from "@/lib/db";
import type { KbArticleDraft } from "@/lib/kb-actions";
import { KbEditor } from "./kb-editor";

/** Данные редактора: категории (из ТЗ и уже использованные) и заголовки для связанных статей. */
export async function KbEditorData(props: {
  id: number | null;
  version: number;
  initial: KbArticleDraft;
  editable: KbSection[];
}) {
  const db = getDb();
  const [all, titles] = await Promise.all([listEmsKbArticles(db), listEmsKbTitles(db)]);
  const categories = [...new Set([...KB_DEFAULT_CATEGORIES, ...all.map((a) => a.category).filter(Boolean)])];
  return <KbEditor {...props} categories={categories} titles={titles} />;
}
