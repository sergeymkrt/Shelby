import { getEmsDocTemplate } from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TemplateEditor } from "@/components/docs/template-editor";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canEditDocTemplates, canFillDocTemplates } from "@/lib/docs";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Шаблон документа" };

/** Редактор шаблона документа (№92): HighStaff и руководство. Адрес `new` — новый шаблон. */
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!(await canEditDocTemplates(viewer))) notFound();
  const t =
    id === "new"
      ? { id: null, version: 0, title: "", items: [] }
      : /^\d{1,9}$/.test(id)
        ? await getEmsDocTemplate(getDb(), Number(id))
        : null;
  if (!t) notFound();
  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { href: "/ems/documents", label: "Документы" },
          { label: t.title || "Новый шаблон" },
        ]}
        title={t.title || "Новый шаблон"}
        lead="Поставьте на лист А4 картинки, надписи и поля, которые потом заполняют."
      />
      <TemplateEditor
        id={t.id}
        version={t.version}
        title={t.title}
        items={t.items}
        canFill={await canFillDocTemplates(viewer)}
      />
    </>
  );
}
