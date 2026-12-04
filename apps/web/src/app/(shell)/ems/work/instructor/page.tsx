import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { WorkBoard } from "@/components/reports/work-board";
import { PageHead } from "@/components/shell/page-head";
import { pageByPath } from "@/lib/pages";
import { reportRegistry } from "@/lib/reports";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Инструктор" };

/** Д1 «Инструктор»: отчёты на повышение обычного состава своего отдела (§7.2), недельников нет. */
export default async function InstructorPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/instructor");
  const a = viewer.actor;
  const instructor = !!a && [...a.positions.values()].some((p) => p.has("instructor"));
  if (!a || !viewer.access.signedIn || !(a.admin || instructor))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const rows = await reportRegistry(viewer, {
    statuses: ["pending", "taken"],
    kinds: ["promotion"],
  });
  return (
    <>
      <PageHead
        overline={page.code}
        title={page.title}
        lead="Отчёты на повышение, которые вы вправе рассмотреть."
        actions={
          <span className="flex flex-wrap gap-4">
            <Link href="/ems/work/actions" className="text-sm text-amber-300 no-underline hover:underline">
              Мои служебные действия
            </Link>
            <Link
              href="/ems/work/reports?kind=promotion"
              className="text-sm text-amber-300 no-underline hover:underline"
            >
              Реестр отчётов
            </Link>
          </span>
        }
      />
      <WorkBoard rows={rows} registry="&kind=promotion" />
    </>
  );
}
