import { canOpen } from "@shelby/core/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { LockIcon } from "lucide-react";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { RankRoster } from "@/components/ranks/rank-roster";
import { PageHead } from "@/components/shell/page-head";
import { pageByPath } from "@/lib/pages";
import { canManageRanks, rankRoster } from "@/lib/ranks";
import { getViewer, initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Кадровые действия" };

/**
 * Д5 «Кадровые действия»: пока — ранги. Выдать тем, у кого нет (стартовая расстановка), и сменить
 * после кадрового аудита о повышении. Переводы и назначения — этап 10.
 */
export default async function PersonnelPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/personnel");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const head = (
    <PageHead
      crumbs={[{ label: "Служебное" }, { label: page.title }]}
      overline="Д5"
      title={page.title}
      lead="Ранги сотрудников. Ранг меняют после сообщения о повышении в канале кадрового аудита — со ссылкой на него."
    />
  );
  if (!(await canManageRanks(viewer)))
    return (
      <>
        {head}
        <EmptyState icon={<LockIcon strokeWidth={1.75} />} title="Ранги выдают HighStaff и руководство">
          HighStaff — сотрудникам своего отдела, ACD, CD и DCD — всем.
        </EmptyState>
      </>
    );

  const people = await rankRoster(viewer);
  return (
    <>
      {head}
      <RankRoster people={people.map((p) => ({ ...p, initials: initialsOf(p.name) }))} />
    </>
  );
}
