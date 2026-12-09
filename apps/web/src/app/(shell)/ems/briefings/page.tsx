import { BRIEFING_PHASE_TITLE, briefingPhase } from "@shelby/core/site";
import { listEmsBriefings } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { PHASE_TONE } from "@/components/briefings/phase";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { TabsRow } from "@/components/tabs-row";
import { briefingRights, canSeeBriefing } from "@/lib/briefings";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "История брифингов" };

const TABS = { active: "Предстоящие и идущие", history: "Прошедшие" } as const;
type Tab = keyof typeof TABS;

/**
 * №119 «История брифингов»: старший состав HAD и руководство видят все, остальные — свои и брифинги своих
 * отделов. Предстоящие и идущие — отдельной вкладкой.
 */
export default async function BriefingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/briefings");
  const rights = briefingRights(viewer);
  if (!rights.view) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const tab: Tab = (await searchParams).tab === "history" ? "history" : "active";
  const rows = (
    await listEmsBriefings(getDb(), {
      statuses: tab === "active" ? ["approval", "scheduled"] : ["ended", "rejected", "cancelled"],
      limit: 300,
    })
  ).filter((b) => canSeeBriefing(viewer, b));
  if (tab === "active") rows.reverse();
  const now = new Date();

  return (
    <>
      <PageHead
        crumbs={[{ label: "EMS" }, { label: page.title }]}
        title={page.title}
        lead={page.lead}
        actions={
          rights.scope.departments.length ? (
            <Button asChild>
              <Link href="/ems/briefings/new">Создать брифинг</Link>
            </Button>
          ) : null
        }
      />
      <TabsRow label="Вкладки">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={`?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm no-underline",
              t === tab
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {TABS[t]}
          </Link>
        ))}
      </TabsRow>
      {rows.length ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">№</th>
                <th className="px-3 py-2 font-medium">Начало, МСК</th>
                <th className="px-3 py-2 font-medium">Отделы</th>
                <th className="px-3 py-2 font-medium">Проводит</th>
                <th className="px-3 py-2 font-medium">Отчёт</th>
                <th className="px-3 py-2 font-medium">Состояние</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const phase = briefingPhase(b, now);
                return (
                  <tr key={b.id} className="row-link border-t hover:bg-accent/40">
                    <td className="px-3 py-2 font-mono">
                      <Link
                        href={`/ems/briefings/${b.id}`}
                        className="row-link-main text-amber-300 no-underline hover:underline"
                      >
                        {b.id}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono">{formatMsk(b.startsAt)}</td>
                    <td className="px-3 py-2">{b.departments.replace(/,/g, ", ")}</td>
                    <td className="px-3 py-2">{b.organizerName}</td>
                    <td className="px-3 py-2">{b.withReport ? "С отчётом" : "Без отчёта"}</td>
                    <td className={cn("px-3 py-2", PHASE_TONE[phase])}>
                      {BRIEFING_PHASE_TITLE[phase]}
                      {b.absent ? (
                        <span className="text-muted-foreground">
                          {" "}
                          · не пришли: {b.absent.split(" ").length}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {tab === "active" ? "Объявленных брифингов нет." : "Прошедших брифингов нет."}
        </p>
      )}
    </>
  );
}
