import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { StatusBadge } from "@/components/forms/status-badge";
import { formatMsk } from "@/lib/format";
import type { ReportRow } from "@/lib/reports";
import { LateBadge } from "@/components/reports/late-badge";

function Count({ title, value, href }: { title: string; value: number; href: string }) {
  return (
    <Link
      href={href}
      className="group grid grid-cols-[minmax(0,1fr)] content-between gap-2 rounded-lg border bg-muted p-2.5 sm:p-4 text-foreground no-underline hover:border-primary/50"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="eyebrow text-[11px] text-muted-foreground max-sm:tracking-normal max-sm:normal-case">
          {title}
        </span>
        <ArrowRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground max-sm:hidden group-hover:text-primary"
        />
      </span>
      <span className="font-display text-2xl font-semibold">{value}</span>
    </Link>
  );
}

/**
 * Очередь «Отчётов»: сколько ждёт, что у меня, что можно перехватить, и первые отчёты в
 * очереди. Полный список и фильтры — на других вкладках.
 */
export function WorkBoard({ rows, registry }: { rows: ReportRow[]; registry: string }) {
  const waiting = rows.filter((r) => r.status === "pending" && r.canTake);
  const mine = rows.filter((r) => r.status === "taken" && r.mine);
  const stale = rows.filter((r) => r.status === "taken" && r.canTake);
  const join = (tab: string, extra = "") => `/ems/work/reports?tab=${tab}${registry}${extra}`;
  // Реестр — от новых к старым, а проверять честнее по порядку подачи: в очереди сначала старые.
  const oldest = (xs: ReportRow[]) => [...xs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const queue = [...oldest(mine), ...oldest(waiting), ...oldest(stale)].slice(0, 10);
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Count title="Ждут проверки" value={waiting.length} href={join("pending")} />
        <Count title="У меня на рассмотрении" value={mine.length} href={join("taken", "&mine=1")} />
        <Count title="Можно перехватить" value={stale.length} href={join("taken")} />
      </div>
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Очередь</h2>
        {queue.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {queue.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/ems/work/reports/${r.id}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-4 py-3 text-foreground no-underline hover:border-primary/50"
                >
                  <span className="font-mono text-xs text-muted-foreground">№{r.id}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {r.authorName}
                    <span className="text-muted-foreground"> · {r.title}</span>
                    {r.rankFrom !== null && r.rankTo !== null ? (
                      <span className="font-mono text-sm text-muted-foreground">
                        {" "}
                        · {r.rankFrom} → {r.rankTo}
                      </span>
                    ) : null}
                  </span>
                  {r.late ? <LateBadge /> : null}
                  <StatusBadge status={r.status} meta={r.status === "taken" ? r.reviewer : null} />
                  <span className="font-mono text-xs text-muted-foreground">{formatMsk(r.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Сейчас проверять нечего.</p>
        )}
      </section>
    </div>
  );
}
