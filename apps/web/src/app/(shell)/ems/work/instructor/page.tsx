import { canOpen } from "@shelby/core/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { WorkBoard } from "@/components/reports/work-board";
import { PageHead } from "@/components/shell/page-head";
import { pageByPath } from "@/lib/pages";
import { reportRegistry } from "@/lib/reports";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Отчёты на повышение" };

/**
 * Д1 «Отчёты на повышение» (раньше «Инструктор»): очередь для инструкторов, HighStaff и руководства — отчёты,
 * которые им видны по §7.2, без недельников.
 */
export default async function InstructorPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/instructor");
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn || !canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const rows = await reportRegistry(viewer, {
    statuses: ["pending", "taken"],
    kinds: ["promotion"],
  });
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Служебное" }, { label: page.title }]}
        title={page.title}
        lead="Отчёты сотрудников, которые ждут проверки."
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
