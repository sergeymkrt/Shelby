import { KB_SECTION_TITLE, type KbSection, kbPlainText } from "@shelby/core/site";
import { listEmsKbArticles } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import {
  canReadKb,
  categoryKbSections,
  editableKbSections,
  kbCategories,
  readableKbSections,
} from "@/lib/kb";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { saveKbCategories } from "@/lib/kb-actions";
import { KbCatalog } from "./kb-catalog";
import { KbCategories } from "./kb-categories";

export const kbSectionPath = (s: KbSection) =>
  s === "ems"
    ? "/ems/kb"
    : s === "hs"
      ? "/ems/kb/highstaff"
      : s === "inst"
        ? "/ems/kb/instructors"
        : `/ems/${s.toLowerCase()}/kb`;

/** Каталог раздела базы знаний: общий (В5) или отдела (Г6). Разделы — вкладками. */
export async function KbSectionPage({ section }: { section: KbSection }) {
  const viewer = await getViewer();
  const page = pageByPath(kbSectionPath(section));
  if (!canReadKb(viewer)) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const readable = await readableKbSections(viewer);
  if (!readable.includes(section))
    return (
      <Denied
        page={page}
        signedIn
        path={page.path}
        reason={
          section === "hs"
            ? "Раздел открыт HighStaff и руководству."
            : section === "inst"
              ? "Раздел открыт инструкторам, HighStaff и руководству."
              : `Раздел открыт отделу ${KB_SECTION_TITLE[section]} и руководству.`
        }
      />
    );
  const [articles, editable, categories, managed] = await Promise.all([
    listEmsKbArticles(getDb(), section),
    editableKbSections(viewer),
    kbCategories(section),
    categoryKbSections(viewer),
  ]);
  const cards = articles.map((a) => ({
    id: a.id,
    title: a.title,
    summary: a.summary,
    category: categories.list.includes(a.category) ? a.category : "",
    coverKey: a.coverKey,
    sections: a.sections.map((s) => KB_SECTION_TITLE[s]),
    updated: formatMskDay(a.updatedAt),
    text: kbPlainText(a.body).slice(0, 5000),
  }));
  const general = section === "ems";
  return (
    <>
      <PageHead
        crumbs={
          general
            ? [{ href: "/ems/home", label: "EMS" }, { label: "База знаний" }]
            : [
                { href: "/ems/home", label: "EMS" },
                { href: "/ems/kb", label: "База знаний" },
                { label: KB_SECTION_TITLE[section] },
              ]
        }
        title={
          general
            ? "База знаний EMS"
            : section === "inst"
              ? "База знаний инструкторов"
              : `База знаний ${KB_SECTION_TITLE[section]}`
        }
        lead={
          general
            ? "Экскурсии, положения устава и ПГО, лекарства и справки, путеводитель и полезные ссылки."
            : section === "hs"
              ? "Материалы для старшего состава."
              : section === "inst"
                ? "Материалы для инструкторов."
                : `Регламенты, нормативы по рангам, инструкции и гайды отдела ${section}.`
        }
        actions={
          editable.includes(section) ? (
            <Button asChild>
              <Link href={`/ems/kb/new?section=${section}`}>
                <PlusIcon />
                Новая статья
              </Link>
            </Button>
          ) : null
        }
      />
      <nav aria-label="Разделы базы знаний" className="flex flex-wrap gap-1 border-b">
        {readable.map((s) => (
          <Link
            key={s}
            href={kbSectionPath(s)}
            aria-current={s === section ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm no-underline",
              s === section
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {KB_SECTION_TITLE[s]}
          </Link>
        ))}
      </nav>
      {managed.includes(section) ? (
        <KbCategories
          key={categories.version}
          list={categories.list}
          save={saveKbCategories.bind(null, section, categories.version)}
        />
      ) : null}
      <KbCatalog
        articles={cards}
        categories={categories.list}
        empty={
          editable.includes(section)
            ? "Статей пока нет. Нажмите «Новая статья», чтобы добавить первую."
            : "Статей пока нет."
        }
      />
    </>
  );
}
