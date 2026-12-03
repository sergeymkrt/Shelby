import { EmptyState } from "@shelby/ui/empty-state";
import { HammerIcon } from "lucide-react";
import { PageHead } from "@/components/shell/page-head";
import { SECTION_TITLE, type SitePage } from "@/lib/pages";

/** Заглушка раздела: код ТЗ, название, что здесь будет и на каком этапе. */
export function StubPage({ page }: { page: SitePage }) {
  // На общих страницах крошка была бы одна и повторяла заголовок.
  const crumbs =
    page.section === "general" ? undefined : [{ label: SECTION_TITLE[page.section] }, { label: page.title }];
  return (
    <>
      <PageHead
        crumbs={crumbs}
        overline={page.code === "—" ? undefined : page.code}
        title={page.title}
        lead={page.lead}
      />
      <EmptyState icon={<HammerIcon strokeWidth={1.75} />} title={`Раздел появится на этапе ${page.stage}`}>
        Сейчас здесь только место под раздел. Что и когда появится — в плане сайта.
      </EmptyState>
    </>
  );
}
