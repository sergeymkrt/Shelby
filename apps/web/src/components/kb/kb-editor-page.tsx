import { KB_DEFAULT_CATEGORIES, type KbSection } from "@shelby/core/site";
import { listEmsKbArticles } from "@shelby/db/site";
import { getDb } from "@/lib/db";
import { canReadKbArticle, readableKbSections } from "@/lib/kb";
import type { KbArticleDraft } from "@/lib/kb-actions";
import { getViewer } from "@/lib/viewer";
import { KbEditor } from "./kb-editor";

/** Данные редактора: категории (из ТЗ и уже использованные) и заголовки для связанных статей. */
export async function KbEditorData(props: {
  id: number | null;
  version: number;
  initial: KbArticleDraft;
  editable: KbSection[];
}) {
  const db = getDb();
  const [articles, readable] = await Promise.all([
    listEmsKbArticles(db),
    getViewer().then(readableKbSections),
  ]);
  const all = articles.filter((a) => canReadKbArticle(readable, a.sections));
  const titles = all
    .map((a) => ({ id: a.id, title: a.title }))
    .sort((a, b) => a.title.localeCompare(b.title, "ru"));
  const categories = [...new Set([...KB_DEFAULT_CATEGORIES, ...all.map((a) => a.category).filter(Boolean)])];
  return <KbEditor {...props} categories={categories} titles={titles} />;
}
