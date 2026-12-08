import { getEmsDocTemplate, listPublishedEmsDocs } from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TemplateFill } from "@/components/docs/template-fill";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canPublishDocs } from "@/lib/docs";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Документ по шаблону" };

/** Документ по шаблону (№92): заполнить поля — получится черновик. Те же, кто загружает документы. */
export default async function FillTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id) || !(await canPublishDocs(await getViewer()))) notFound();
  const db = getDb();
  const [t, docs] = await Promise.all([getEmsDocTemplate(db, Number(id)), listPublishedEmsDocs(db)]);
  if (!t) notFound();
  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { href: "/ems/documents", label: "Документы" },
          { label: t.title },
        ]}
        title={t.title}
        lead="Заполните поля — документ сохранится черновиком, опубликуете его сами."
      />
      <TemplateFill
        templateTitle={t.title}
        items={t.items}
        categories={[...new Set(docs.map((d) => d.category).filter(Boolean))]}
      />
    </>
  );
}
