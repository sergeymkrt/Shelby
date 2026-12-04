import { KB_SECTION_TITLE, KB_SECTIONS, type KbSection, kbPlainText } from "@shelby/core/site";
import { listEmsKbArticles } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import { canReadKb, editableKbSections } from "@/lib/kb";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { KbCatalog } from "./kb-catalog";

export const kbSectionPath = (s: KbSection) => (s === "ems" ? "/ems/kb" : `/ems/${s.toLowerCase()}/kb`);

/** Каталог раздела базы знаний: общий (В5) или отдела (Г6). Разделы — вкладками. */
export async function KbSectionPage({ section }: { section: KbSection }) {
  const viewer = await getViewer();
  const page = pageByPath(kbSectionPath(section));
  if (!canReadKb(viewer)) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const [articles, editable] = await Promise.all([
    listEmsKbArticles(getDb(), section),
    editableKbSections(viewer),
  ]);
  const cards = articles.map((a) => ({
    id: a.id,
    title: a.title,
    summary: a.summary,
    category: a.category,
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
                { href: `/ems/${section.toLowerCase()}`, label: section },
                { label: "База знаний" },
              ]
        }
        overline={general ? "В5" : "Г6"}
        title={general ? "База знаний EMS" : `База знаний ${section}`}
        lead={
          general
            ? "Экскурсии, положения устава и ПГО, лекарства и справки, путеводитель и полезные ссылки."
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
        {KB_SECTIONS.map((s) => (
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
      <KbCatalog
        articles={cards}
        empty={
          editable.includes(section)
            ? "Статей пока нет. Нажмите «Новая статья», чтобы добавить первую."
            : "Статей пока нет."
        }
      />
    </>
  );
}
