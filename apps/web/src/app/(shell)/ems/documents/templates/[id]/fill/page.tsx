import { getEmsDocTemplate } from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TemplateFill } from "@/components/docs/template-fill";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canFillDocTemplates } from "@/lib/docs";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Заполнить шаблон" };

/** Документ по шаблону (№92): заполнить поля — получится картинка, её можно сохранить и черновиком. Только руководство. */
export default async function FillTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id) || !(await canFillDocTemplates(await getViewer()))) notFound();
  const t = await getEmsDocTemplate(getDb(), Number(id));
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
        lead="Заполните поля и сохраните лист картинкой. Шаблон останется прежним — его можно заполнять сколько угодно раз."
      />
      <TemplateFill templateTitle={t.title} items={t.items} />
    </>
  );
}
