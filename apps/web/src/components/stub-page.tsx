import { EmptyState } from "@shelby/ui/empty-state";
import { HammerIcon } from "lucide-react";
import { PageHead } from "@/components/shell/page-head";
import { SECTION_TITLE, type SitePage } from "@/lib/pages";

/** Заглушка раздела, который ещё не готов. */
export function StubPage({ page }: { page: SitePage }) {
  // На общих страницах крошка была бы одна и повторяла заголовок.
  const crumbs =
    page.section === "general" ? undefined : [{ label: SECTION_TITLE[page.section] }, { label: page.title }];
  return (
    <>
      <PageHead crumbs={crumbs} title={page.title} lead={page.lead} />
      <EmptyState icon={<HammerIcon strokeWidth={1.75} />} title="Скоро откроется">
        Мы ещё готовим этот раздел.
      </EmptyState>
    </>
  );
}
