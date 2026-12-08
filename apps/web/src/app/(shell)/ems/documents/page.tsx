import { listEmsDocTemplates, listMyEmsDocDrafts, listPublishedEmsDocs } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import type { Metadata } from "next";
import Link from "next/link";
import { DocCard, DocRegistry } from "@/components/docs/doc-registry";
import { NewDoc } from "@/components/docs/doc-upload";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canEditDocTemplates, canFillDocTemplates, canPublishDocs, docCards } from "@/lib/docs";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Официальные документы" };

const sectionTitle = "m-0 font-display text-xl font-semibold tracking-[-0.02em]";

/**
 * Б3 «Официальные документы»: реестр опубликованных (виден всем), свои черновики и загрузка — для PSID,
 * инструкторов, HighStaff и руководства. Шаблоны А4 (№92) — старшему составу и руководству.
 */
export default async function DocumentsPage() {
  const db = getDb();
  const viewer = await getViewer();
  const [published, publisher] = await Promise.all([listPublishedEmsDocs(db), canPublishDocs(viewer)]);
  const [designer, filler] = await Promise.all([canEditDocTemplates(viewer), canFillDocTemplates(viewer)]);
  const templates = filler || designer ? await listEmsDocTemplates(db) : [];
  const drafts = viewer.discordId ? await listMyEmsDocDrafts(db, viewer.discordId) : [];
  const [cards, draftCards] = await Promise.all([docCards(published), docCards(drafts)]);
  const categories = [...new Set(published.map((d) => d.category).filter(Boolean))];

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Документы" }]}
        title="Официальные документы"
        lead="Приказы, протоколы и другие документы EMS: открыть, скачать, поделиться ссылкой."
      />

      {publisher ? (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <NewDoc categories={categories} />
          </div>
        </section>
      ) : null}

      {templates.length || designer ? (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className={sectionTitle}>Шаблоны</h2>
            {designer ? (
              <Button asChild size="sm" variant="secondary">
                <Link href="/ems/documents/templates/new">Новый шаблон</Link>
              </Button>
            ) : null}
          </div>
          {templates.length ? (
            <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3">
              {templates.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-lg border bg-card px-4 py-3">
                  <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
                  {filler ? (
                    <Button asChild size="sm">
                      <Link href={`/ems/documents/templates/${t.id}/fill`}>Заполнить</Link>
                    </Button>
                  ) : null}
                  {designer ? (
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/ems/documents/templates/${t.id}`}>Изменить</Link>
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Шаблонов пока нет.</p>
          )}
        </section>
      ) : null}

      {draftCards.length ? (
        <section className="grid gap-3">
          <h2 className={sectionTitle}>Мои черновики</h2>
          <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
            {draftCards.map((d) => (
              <DocCard key={d.id} d={d} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="grid gap-4">
        <h2 className={sectionTitle}>Реестр</h2>
        <DocRegistry docs={cards} />
      </section>
    </>
  );
}
