import { isKbSection } from "@shelby/core/site";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Denied } from "@/components/denied";
import { KbEditorData } from "@/components/kb/kb-editor-page";
import { PageHead } from "@/components/shell/page-head";
import { canReadKb, editableKbSections } from "@/lib/kb";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Новая статья" };

export default async function NewKbArticlePage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const viewer = await getViewer();
  const editable = await editableKbSections(viewer);
  const page = pageByPath("/ems/kb/new");
  if (!editable.length && canReadKb(viewer)) redirect("/ems/kb");
  if (!editable.length) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const wanted = (await searchParams).section;
  const section = isKbSection(wanted) && editable.includes(wanted) ? wanted : editable[0]!;
  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems/home", label: "EMS" },
          { href: "/ems/kb", label: "База знаний" },
          { label: "Новая статья" },
        ]}
        overline="В5"
        title="Новая статья"
      />
      <KbEditorData
        id={null}
        version={0}
        editable={editable}
        initial={{
          title: "",
          summary: "",
          category: "",
          body: "",
          coverKey: null,
          sections: [section],
          related: [],
        }}
      />
    </>
  );
}
