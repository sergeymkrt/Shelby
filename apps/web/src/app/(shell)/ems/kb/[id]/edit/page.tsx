import { canEditKbArticle } from "@shelby/core/site";
import { getEmsKbArticle } from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Denied } from "@/components/denied";
import { KbEditorData } from "@/components/kb/kb-editor-page";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canReadKb, editableKbSections } from "@/lib/kb";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Правка статьи" };

export default async function EditKbArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const id = Number((await params).id);
  const a = Number.isSafeInteger(id) && id > 0 ? await getEmsKbArticle(getDb(), id) : null;
  if (!a) notFound();
  const editable = await editableKbSections(viewer);
  if (!canEditKbArticle(editable, a.sections)) {
    if (canReadKb(viewer)) redirect(`/ems/kb/${a.id}`);
    const page = pageByPath("/ems/kb/[id]/edit");
    return <Denied page={page} signedIn={viewer.access.signedIn} path={`/ems/kb/${a.id}/edit`} />;
  }
  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems/home", label: "EMS" },
          { href: "/ems/kb", label: "База знаний" },
          { href: `/ems/kb/${a.id}`, label: a.title },
          { label: "Правка" },
        ]}
        title="Правка статьи"
      />
      <KbEditorData
        id={a.id}
        version={a.version}
        editable={editable}
        initial={{
          title: a.title,
          summary: a.summary,
          category: a.category,
          body: a.body,
          coverKey: a.coverKey,
          sections: a.sections,
          related: a.related.map((r) => r.id),
        }}
      />
    </>
  );
}
