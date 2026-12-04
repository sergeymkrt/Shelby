import type { Metadata } from "next";
import { EditProvider } from "@/components/content/edit-provider";
import { HelpView } from "@/components/home/help-view";
import { PageHead } from "@/components/shell/page-head";
import { HELP } from "@/content/pages";
import { loadPageContent } from "@/lib/content";

export const metadata: Metadata = { title: "Помощь" };

/** А3 «Помощь»: публичная справка. Служебные инструкции — в базах знаний EMS (В5, Г6), не здесь. */
export default async function HelpPage() {
  const content = await loadPageContent(HELP);
  return (
    <EditProvider {...content}>
      <PageHead overline="А3" title="Помощь" />
      <HelpView />
    </EditProvider>
  );
}
