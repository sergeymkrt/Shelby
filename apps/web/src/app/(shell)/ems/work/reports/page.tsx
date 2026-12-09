import { EMS_DEPARTMENTS } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { FilterFold } from "@/components/filter-fold";
import { StatusBadge } from "@/components/forms/status-badge";
import { PageHead } from "@/components/shell/page-head";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { canSeeReports, REPORT_TABS, type ReportTab, reportRegistry } from "@/lib/reports";
import { getViewer } from "@/lib/viewer";
import { LateBadge } from "@/components/reports/late-badge";
import { WorkBoard } from "@/components/reports/work-board";
import { TabsRow } from "@/components/tabs-row";

export const metadata: Metadata = { title: "Отчёты" };

type Search = {
  tab?: string;
  dept?: string;
  kind?: string;
  q?: string;
  mine?: string;
  from?: string;
  to?: string;
  rank?: string;
};

const field =
  "h-9 rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

const QUEUE = "queue";
type Tab = typeof QUEUE | ReportTab;

const KINDS = [
  ["", "Все отчёты"],
  ["promotion", "Повышения"],
  ["weekly", "Недельники"],
] as const;

/** Дата из поля «ГГГГ-ММ-ДД» — начало суток по МСК в UTC. */
function mskDay(v: string | undefined, plusDays = 0): Date | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const t = Date.parse(`${v}T00:00:00+03:00`);
  return Number.isNaN(t) ? undefined : new Date(t + plusDays * 86_400_000);
}

/**
 * «Отчёты» (Д1–Д3): очередь проверяющего и реестр — «Ожидают / На рассмотрении / Все / История» с фильтрами
 * по отделу, автору, своему рассмотрению, датам и целевому рангу; сверху — повышения или недельники. Видно то,
 * что разрешает матрица §7.2.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/reports");
  if (!(await canSeeReports(viewer)))
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт старшему составу, инструкторам, отделам HAD и DI."
      />
    );
  const sp = await searchParams;
  const dept = sp.dept === "HS" ? "" : EMS_DEPARTMENTS.find((d) => d === sp.dept);
  const kind = sp.kind === "promotion" || sp.kind === "weekly" ? sp.kind : undefined;
  const rank = Number(sp.rank);
  const more = !!(sp.from || sp.to || sp.rank);
  const filtered = more || !!(sp.q || sp.dept || sp.mine);
  // Очередь — тем, кто проверяет (средний состав HAD только смотрит, DI проверяет IN); ссылка с фильтром — сразу в реестр.
  const reviewer = viewer.access.emsStaff || viewer.access.admin || !!viewer.actor?.departments.has("DI");
  const tab: Tab =
    sp.tab && sp.tab in REPORT_TABS
      ? (sp.tab as ReportTab)
      : reviewer && (sp.tab === QUEUE || !filtered)
        ? QUEUE
        : "pending";
  const queue = tab === QUEUE;
  const rows = await reportRegistry(viewer, {
    statuses: queue ? ["pending", "taken"] : REPORT_TABS[tab].statuses,
    kinds: kind ? [kind] : undefined,
    ...(queue
      ? {}
      : {
          departments: dept === undefined ? undefined : [dept],
          author: sp.q,
          reviewerId: sp.mine === "1" ? (viewer.discordId ?? undefined) : undefined,
          from: mskDay(sp.from),
          to: mskDay(sp.to, 1),
          rankTo: Number.isInteger(rank) && rank > 0 ? rank : undefined,
        }),
  });
  const tabs: [Tab, string][] = (Object.keys(REPORT_TABS) as ReportTab[]).map((t) => [
    t,
    REPORT_TABS[t].title,
  ]);
  if (reviewer) tabs.unshift([QUEUE, "Очередь"]);
  const keep = (patch: Partial<Search>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) q.set(k, v);
    return `?${q.toString()}`;
  };

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead="Отчёты на повышение и недельники, которые вы видите и проверяете. Бронь на рассмотрении — 30 минут."
      />
      <TabsRow label="Вкладки">
        {tabs.map(([t, title]) => (
          <Link
            key={t}
            href={t === QUEUE ? `?tab=${QUEUE}${kind ? `&kind=${kind}` : ""}` : keep({ tab: t })}
            aria-current={t === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm no-underline",
              t === tab
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {title}
          </Link>
        ))}
      </TabsRow>
      <nav aria-label="Тип отчёта" className="flex flex-wrap gap-1">
        {KINDS.map(([k, title]) => (
          <Link
            key={k}
            href={keep({ tab, kind: k })}
            aria-current={k === (kind ?? "") ? "true" : undefined}
            className={cn(
              "inline-flex h-8 items-center rounded-full px-3 text-sm no-underline",
              k === (kind ?? "")
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-secondary-foreground hover:bg-ink-700",
            )}
          >
            {title}
          </Link>
        ))}
      </nav>
      {!queue && (rows.length || filtered) ? (
        <FilterFold active={[sp.q, sp.dept, sp.mine, sp.from, sp.to, sp.rank].filter(Boolean).length}>
          <form key={JSON.stringify(sp)} method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="tab" value={tab} />
            {kind ? <input type="hidden" name="kind" value={kind} /> : null}
            <label className="grid gap-1 text-xs text-muted-foreground">
              Автор
              <input
                name="q"
                defaultValue={sp.q ?? ""}
                placeholder="Имя или Static"
                className={cn(field, "w-40")}
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Отдел
              <select name="dept" defaultValue={sp.dept ?? ""} className={field}>
                <option value="">Все</option>
                {EMS_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
                <option value="HS">High Staff</option>
              </select>
            </label>
            <label className="flex h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="mine"
                value="1"
                defaultChecked={sp.mine === "1"}
                className="accent-primary"
              />
              Мои проверки
            </label>
            <button
              type="submit"
              className="h-9 rounded-md bg-secondary px-4 text-sm text-secondary-foreground hover:bg-ink-700"
            >
              Показать
            </button>
            <Link
              href={`?tab=${tab}${kind ? `&kind=${kind}` : ""}`}
              className="h-9 px-2 text-sm leading-9 text-muted-foreground"
            >
              Сбросить
            </Link>
            {/* Закрытые поля тоже отправляются. */}
            <details open={more} className="basis-full">
              <summary className="inline-flex cursor-pointer text-sm text-amber-300 hover:underline">
                Ещё фильтры
              </summary>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Подан с
                  <input type="date" name="from" defaultValue={sp.from ?? ""} className={field} />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  по
                  <input type="date" name="to" defaultValue={sp.to ?? ""} className={field} />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  На ранг
                  <input
                    type="number"
                    name="rank"
                    min={1}
                    max={16}
                    defaultValue={sp.rank ?? ""}
                    className={cn(field, "w-20")}
                  />
                </label>
              </div>
            </details>
          </form>
        </FilterFold>
      ) : null}

      {queue ? (
        <WorkBoard rows={rows} registry={kind ? `&kind=${kind}` : ""} />
      ) : rows.length ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="phone-cards w-full border-collapse text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">№</th>
                <th className="px-3 py-2 font-medium">Отчёт</th>
                <th className="px-3 py-2 font-medium">Автор</th>
                <th className="px-3 py-2 font-medium">Ранг</th>
                <th className="px-3 py-2 font-medium">Статус</th>
                <th className="px-3 py-2 font-medium">Подан</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="row-link border-t bg-card hover:bg-accent/40">
                  <td className="px-3 py-2 font-mono">
                    <Link
                      href={`/ems/work/reports/${r.id}`}
                      className="row-link-main text-amber-300 no-underline hover:underline"
                    >
                      {r.id}
                    </Link>
                  </td>
                  <td data-phone="title" className="px-3 py-2">
                    <Link
                      href={`/ems/work/reports/${r.id}`}
                      className="text-foreground no-underline hover:underline"
                    >
                      {r.title}
                    </Link>
                    {r.late ? <LateBadge /> : null}
                  </td>
                  <td data-phone="wide" className="px-3 py-2">
                    {r.authorName}
                    {r.staticId ? (
                      <span className="ml-1 font-mono text-xs text-muted-foreground">{r.staticId}</span>
                    ) : null}
                  </td>
                  <td
                    data-label="Ранг"
                    data-phone={r.rankFrom !== null && r.rankTo !== null ? undefined : "hide"}
                    className="px-3 py-2 font-mono"
                  >
                    {r.rankFrom !== null && r.rankTo !== null ? `${r.rankFrom} → ${r.rankTo}` : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      status={r.status}
                      meta={r.status === "taken" ? (r.mine ? "вы" : r.reviewer) : null}
                    />
                    {r.canTake && r.status === "taken" ? (
                      <span className="ml-2 text-xs text-primary">можно перехватить</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                    {formatMsk(r.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {filtered ? "По этим фильтрам ничего нет." : "Отчётов нет."}
        </p>
      )}
    </>
  );
}
