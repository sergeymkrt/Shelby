import { listMyEmsDocDrafts, listPublishedEmsDocs } from "@shelby/db/site";
import type { Metadata } from "next";
import { DocCard, DocRegistry } from "@/components/docs/doc-registry";
import { NewDoc } from "@/components/docs/doc-upload";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canPublishDocs, docCards } from "@/lib/docs";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Официальные документы" };

const sectionTitle = "m-0 font-display text-xl font-semibold tracking-[-0.02em]";

/**
 * Б3 «Официальные документы»: реестр опубликованных (виден всем), свои черновики и загрузка — для PSID,
 * инструкторов, HighStaff и руководства. Шаблоны документов — после образцов (Q14).
 */
export default async function DocumentsPage() {
  const db = getDb();
  const viewer = await getViewer();
  const [published, publisher] = await Promise.all([listPublishedEmsDocs(db), canPublishDocs(viewer)]);
  const drafts = viewer.discordId ? await listMyEmsDocDrafts(db, viewer.discordId) : [];
  const [cards, draftCards] = await Promise.all([docCards(published), docCards(drafts)]);
  const categories = [...new Set(published.map((d) => d.category).filter(Boolean))];

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems/info", label: "EMS" }, { label: "Документы" }]}
        overline="Б3"
        title="Официальные документы"
        lead="Приказы, протоколы и другие документы EMS: открыть, скачать, поделиться ссылкой."
      />

      {publisher ? (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <NewDoc categories={categories} />
            <span
              className="inline-flex h-10 items-center rounded-md border border-dashed px-4 text-sm text-muted-foreground"
              title="Шаблоны появятся после образцов документов"
            >
              Создать по шаблону — скоро
            </span>
          </div>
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
