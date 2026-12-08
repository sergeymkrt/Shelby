import { isLeadership } from "@shelby/core/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { WorkBoard } from "@/components/reports/work-board";
import { PageHead } from "@/components/shell/page-head";
import { pageByPath } from "@/lib/pages";
import { reportRegistry } from "@/lib/reports";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "HighStaff" };

/** Д2 «HighStaff»: отчёты на повышение и недельники своего отдела и общего HighStaff (§7.2). */
export default async function HighStaffPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/highstaff");
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn || !(a.admin || a.highStaff || isLeadership(a)))
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт HighStaff и руководству."
      />
    );
  const rows = await reportRegistry(viewer, { statuses: ["pending", "taken"] });
  const promotions = rows.filter((r) => r.kind === "promotion");
  const weekly = rows.filter((r) => r.kind === "weekly");
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Служебное" }, { label: page.title }]}
        title={page.title}
        lead="Отчёты на повышение и недельники, которые вы вправе рассмотреть."
        actions={
          <span className="flex flex-wrap gap-4">
            <Link href="/ems/work/actions" className="text-sm text-amber-300 no-underline hover:underline">
              Мои служебные действия
            </Link>
            <Link href="/ems/work/reports" className="text-sm text-amber-300 no-underline hover:underline">
              Реестр отчётов
            </Link>
          </span>
        }
      />
      <section className="grid gap-4">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Повышения</h2>
        <WorkBoard rows={promotions} registry="&kind=promotion" />
      </section>
      <section className="grid gap-4">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Недельники</h2>
        <WorkBoard rows={weekly} registry="&kind=weekly" />
      </section>
    </>
  );
}
