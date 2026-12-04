import type { Metadata } from "next";
import { LeaderList } from "@/components/leadership/leader-list";
import { PageHead } from "@/components/shell/page-head";
import { listLeadership } from "@/lib/public-ems";
import { initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Руководство и старший состав" };

/** Б7: руководство и старший состав EMS по ролям сервера EMS — без ручного списка. */
export default async function LeadershipPage() {
  const people = await listLeadership();
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems/info", label: "EMS" }, { label: "Руководство" }]}
        overline="Б7"
        title="Руководство и старший состав"
        lead="Список строится по ролям на сервере EMS. Чтобы написать человеку в Discord, скопируйте его Discord ID."
      />
      <LeaderList people={people.map((p) => ({ ...p, initials: initialsOf(p.name) }))} />
    </>
  );
}
