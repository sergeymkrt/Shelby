import {
  isTakeStale,
  toMskLocal,
  WORK_KIND_TITLE,
  WORK_REQUEST_PHASE_TITLE,
  workDueAt,
  workRequestPhase,
} from "@shelby/core/site";
import {
  type EmsWorkReportRow,
  type EmsWorkRequestRow,
  listEmsBriefings,
  listEmsWorkReports,
  listEmsWorkRequests,
  workDashboard,
} from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { AbsenceOwnActions } from "@/components/absences/own-actions";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { BriefingCreate, type BriefingEdit, BriefingEditToggle } from "@/components/work/briefing-create";
import { RequestForm } from "@/components/work/request-form";
import { WorkCard, WorkStatus } from "@/components/work/work-card";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { disciplineRights } from "@/lib/punishments";
import { getViewer, type Viewer } from "@/lib/viewer";
import {
  briefingOrganizers,
  canManageBriefing,
  canRequestFrom,
  currentWorkRules,
  workEmployees,
  workPeriod,
  workReportAccess,
  workRequestAccess,
  workRights,
} from "@/lib/work";
import { cancelBriefing, cancelWorkRequest } from "@/lib/work-actions";
import { RichLine, RichText } from "@/components/content/rich-text";
import { TabsRow } from "@/components/tabs-row";

export const metadata: Metadata = { title: "Контроль работы" };

type Search = { kind?: string; tab?: string; q?: string; phase?: string };

const TABS = {
  briefings: "Брифинги",
  requests: "Запросы",
  waiting: "Ожидают",
  taken: "Взято",
  checked: "Проверено мной",
  history: "История",
} as const;
type Tab = keyof typeof TABS;

const PHASES: Record<string, string> = {
  waiting: "Ждут ответа",
  overdue: WORK_REQUEST_PHASE_TITLE.overdue,
  answered: WORK_REQUEST_PHASE_TITLE.answered,
  cancelled: WORK_REQUEST_PHASE_TITLE.cancelled,
  all: "Все",
};

const field =
  "h-9 rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

function Counter({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link
      href={href}
      className="grid grid-cols-[minmax(0,1fr)] content-between gap-1 rounded-lg border bg-muted p-2.5 sm:p-4 text-foreground no-underline hover:border-primary/50"
    >
      <span className="eyebrow text-[11px] text-muted-foreground max-sm:tracking-normal max-sm:normal-case">
        {label}
      </span>
      <span className="font-display text-2xl font-semibold">{value}</span>
    </Link>
  );
}

async function Cards({ viewer, rows, empty }: { viewer: Viewer; rows: EmsWorkReportRow[]; empty: string }) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  const access = await Promise.all(rows.map((r) => workReportAccess(viewer, r)));
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((r, i) => (
        <WorkCard key={r.id} r={r} me={viewer.discordId!} access={access[i]!} />
      ))}
    </div>
  );
}

/** Запросы: сотрудник, инициатор, период, срок, состояние, ответ; отменить и «Создать взыскание». */
async function RequestTable({
  viewer,
  rows,
  punish,
}: {
  viewer: Viewer;
  rows: EmsWorkRequestRow[];
  punish: boolean;
}) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">Запросов нет.</p>;
  const now = new Date();
  const reports = new Map(
    (
      await listEmsWorkReports(getDb(), {
        ids: rows.map((r) => r.reportId).filter((x): x is number => x !== null),
      })
    ).map((r) => [r.id, r]),
  );
  const access = await Promise.all(rows.map((r) => workRequestAccess(viewer, r)));
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">№</th>
            <th className="px-3 py-2 font-medium">Сотрудник</th>
            <th className="px-3 py-2 font-medium">Инициатор</th>
            <th className="px-3 py-2 font-medium">Период, МСК</th>
            <th className="px-3 py-2 font-medium">Срок ответа</th>
            <th className="px-3 py-2 font-medium">Состояние</th>
            <th className="px-3 py-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const phase = workRequestPhase(r, now);
            const report = r.reportId ? reports.get(r.reportId) : undefined;
            const failed = phase === "overdue" || report?.status === "rejected";
            return (
              <tr key={r.id} className="border-t bg-card align-top">
                <td className="px-3 py-2 font-mono">{r.id}</td>
                <td className="px-3 py-2">
                  {r.subjectName}
                  <span className="block font-mono text-xs text-muted-foreground">
                    {[r.staticId, r.department || null].filter(Boolean).join(" · ") || "—"}
                  </span>
                  {r.note ? (
                    <span className="block text-xs text-muted-foreground">
                      <RichLine text={r.note} />
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2">{r.initiatorName}</td>
                <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{workPeriod(r)}</td>
                <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{formatMsk(r.dueAt)}</td>
                <td className="px-3 py-2">
                  <span
                    className={cn(
                      "text-sm",
                      phase === "overdue" ? "text-ems-foreground" : phase === "open" ? "text-info" : "",
                    )}
                  >
                    {WORK_REQUEST_PHASE_TITLE[phase]}
                  </span>
                  {report ? (
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <Link
                        href={`/ems/work/control/${report.id}`}
                        className="text-amber-300 no-underline hover:underline"
                      >
                        Отчёт №{report.id}
                      </Link>
                      <WorkStatus r={report} />
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  <div className="grid justify-items-start gap-2">
                    {failed && punish ? (
                      <Link
                        href={`/ems/work/discipline?tab=new&subject=${r.subjectId}`}
                        className="text-sm whitespace-nowrap text-amber-300 no-underline hover:underline"
                      >
                        Создать взыскание
                      </Link>
                    ) : null}
                    {access[i]!.cancel ? (
                      <AbsenceOwnActions cancel={cancelWorkRequest.bind(null, r.id)} what="запрос" />
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Д6 «Контроль работы»: один реестр с переключателем «После брифинга» / «Проделанная работа»; вкладки
 * Ожидают, Взято, Проверено мной, История; ещё «Брифинги» и «Запросы» с формами создания
 * (запросы после брифингов — тоже в «Запросах»).
 * HighStaff HAD и руководство видят и проверяют всё; остальные — где они организатор или инициатор.
 */
export default async function WorkControlPage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/control");
  const me = viewer.discordId;
  if (!me) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const rights = await workRights(viewer);
  if (!rights.view) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const sp = await searchParams;
  const kind = sp.kind === "briefing" ? "briefing" : "request";
  const tabs = (Object.keys(TABS) as Tab[]).filter(
    (t) => t !== (kind === "request" ? "briefings" : "requests"),
  );
  const tab: Tab = tabs.includes(sp.tab as Tab) ? (sp.tab as Tab) : tabs[0]!;
  const scope = rights.all ? undefined : me;
  const db = getDb();
  const now = new Date();
  const href = (patch: Partial<Search>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ kind, tab, q: sp.q, ...patch })) if (v) q.set(k, v);
    return `?${q.toString()}`;
  };

  let body: React.ReactNode;
  if (tab === "briefings") {
    const [rows, staff, organizers] = await Promise.all([
      listEmsBriefings(db, { organizerId: scope }),
      rights.briefing ? workEmployees() : Promise.resolve([]),
      rights.briefing ? briefingOrganizers() : Promise.resolve([]),
    ]);
    const manage = new Set<number>();
    for (const b of rows) if (await canManageBriefing(viewer, b.organizerId)) manage.add(b.id);
    // Что уже выбрано — в форму правки (№100).
    const editOf = (b: (typeof rows)[number]): BriefingEdit => {
      const participants = JSON.parse(b.participants) as { id: string; name: string }[];
      const asked = new Set(b.requests.filter((r) => r.status !== "cancelled").map((r) => r.subjectId));
      const time = (d: Date | null) => (d ? toMskLocal(d) : "");
      return {
        id: b.id,
        form: {
          title: b.title,
          heldAt: time(b.heldAt),
          periodFrom: time(b.periodFrom),
          periodTo: time(b.periodTo),
          dueAt: time(b.dueAt),
          note: b.note,
        },
        organizer: { id: b.organizerId, name: b.organizerName },
        organizers: organizers.map((o) => ({ id: o.discordId, name: o.name })),
        participants,
        withReport: b.dueAt !== null,
        skip: b.dueAt ? participants.map((p) => p.id).filter((id) => !asked.has(id)) : [],
      };
    };
    body = (
      <>
        {rights.briefing ? (
          <section className="grid gap-3">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Создать брифинг</h2>
            <BriefingCreate employees={staff.filter((e) => e.discordId !== me)} />
          </section>
        ) : null}
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Брифинги</h2>
          {rows.length ? null : <p className="m-0 text-sm text-muted-foreground">Брифингов нет.</p>}
          {rows.map((b) => (
            <article key={b.id} className="grid gap-2 rounded-xl border bg-card p-5 text-sm">
              <h3 className="m-0 font-display text-base font-semibold">
                №{b.id} · {b.title}
                {b.cancelledAt ? <span className="text-muted-foreground"> — отменён</span> : null}
              </h3>
              <p className="m-0">
                <span className="font-mono">{formatMsk(b.heldAt)} МСК</span>, организатор — {b.organizerName}
              </p>
              <p className="m-0 text-muted-foreground">
                Участники:{" "}
                {(JSON.parse(b.participants) as { id: string; name: string }[])
                  .map((p) => {
                    const r = b.requests.findLast((x) => x.subjectId === p.id);
                    return r
                      ? `${p.name} (${WORK_REQUEST_PHASE_TITLE[workRequestPhase(r, now)].toLowerCase()})`
                      : p.name;
                  })
                  .join(", ")}
              </p>
              {b.periodFrom && b.periodTo && b.dueAt ? (
                <p className="m-0">
                  Отчёт за{" "}
                  <span className="font-mono">
                    {workPeriod({ periodFrom: b.periodFrom, periodTo: b.periodTo })}
                  </span>
                  , сдать до <span className="font-mono">{formatMsk(b.dueAt)}</span> МСК. Сдали:{" "}
                  {b.requests.filter((r) => r.status === "answered").length} из{" "}
                  {b.requests.filter((r) => b.cancelledAt || r.status !== "cancelled").length}.
                </p>
              ) : null}
              {b.note ? <RichText text={b.note} className="text-sm" /> : null}
              {manage.has(b.id) && !b.cancelledAt ? (
                <>
                  <BriefingEditToggle employees={staff} edit={editOf(b)} />
                  <AbsenceOwnActions cancel={cancelBriefing.bind(null, b.id)} what="брифинг" />
                </>
              ) : null}
            </article>
          ))}
        </section>
      </>
    );
  } else if (tab === "requests") {
    const phase = sp.phase && sp.phase in PHASES ? sp.phase : "waiting";
    const [rows, staff, { rules }, discipline] = await Promise.all([
      listEmsWorkRequests(db, {
        initiatorId: scope,
        phase: phase === "all" ? undefined : phase,
        q: sp.q,
        limit: 200,
      }),
      rights.request.length ? workEmployees() : Promise.resolve([]),
      currentWorkRules(),
      disciplineRights(viewer),
    ]);
    const employees = staff.filter(
      (e) => e.discordId !== me && canRequestFrom(rights.request, e.departments),
    );
    body = (
      <>
        {rights.request.length ? (
          <section className="grid gap-3">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Запросить работу</h2>
            <RequestForm
              employees={employees}
              presets={rules.periodPresets}
              defaultDue={toMskLocal(workDueAt(now, rules))}
              note={rules.note}
            />
          </section>
        ) : null}
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
            {rights.all ? "Все запросы" : "Мои запросы"}
          </h2>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="kind" value="request" />
            <input type="hidden" name="tab" value="requests" />
            <label className="grid gap-1 text-xs text-muted-foreground">
              Поиск
              <input
                name="q"
                defaultValue={sp.q ?? ""}
                placeholder="Имя, Static, инициатор"
                className={cn(field, "w-52")}
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Состояние
              <select name="phase" defaultValue={phase} className={field}>
                {Object.entries(PHASES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="h-9 rounded-md bg-secondary px-4 text-sm text-secondary-foreground hover:bg-ink-700"
            >
              Показать
            </button>
          </form>
          <RequestTable viewer={viewer} rows={rows} punish={discipline.create.length > 0} />
        </section>
      </>
    );
  } else {
    const base = { kind, organizerId: scope, q: sp.q, limit: 200 };
    let rows: EmsWorkReportRow[];
    let empty: string;
    if (tab === "waiting") {
      rows = (await listEmsWorkReports(db, { ...base, status: "pending" })).filter(
        (r) => !r.takenBy || isTakeStale(r.takenAt, now),
      );
      empty = "Отчётов, которые ждут проверки, нет.";
    } else if (tab === "taken") {
      rows = (await listEmsWorkReports(db, { ...base, status: "pending", taken: true }))
        .filter((r) => !isTakeStale(r.takenAt, now))
        .sort((a, b) => Number(b.takenBy === me) - Number(a.takenBy === me));
      empty = "Взятых на проверку отчётов нет.";
    } else if (tab === "checked") {
      rows = await listEmsWorkReports(db, { kind, decidedBy: me, q: sp.q, limit: 200 });
      empty = "Вы ещё не проверяли отчёты этого вида.";
    } else {
      rows = await listEmsWorkReports(db, { ...base, status: "decided" });
      empty = "Проверенных отчётов нет.";
    }
    body = (
      <>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="tab" value={tab} />
          <label className="grid gap-1 text-xs text-muted-foreground">
            Поиск
            <input
              name="q"
              defaultValue={sp.q ?? ""}
              placeholder="Имя, Static, отдел, организатор"
              className={cn(field, "w-64")}
            />
          </label>
          <button
            type="submit"
            className="h-9 rounded-md bg-secondary px-4 text-sm text-secondary-foreground hover:bg-ink-700"
          >
            Найти
          </button>
          {sp.q ? (
            <Link href={href({ q: undefined })} className="h-9 px-2 text-sm leading-9 text-muted-foreground">
              Сбросить
            </Link>
          ) : null}
        </form>
        <Cards viewer={viewer} rows={rows} empty={empty} />
      </>
    );
  }

  const dash = await workDashboard(db, scope, now);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead={
          rights.all
            ? "Отчёты после брифинга и о проделанной работе. HighStaff HAD и руководство проверяют все; остальные — где указаны организатором или инициатором."
            : "Отчёты, где вы указаны организатором брифинга или инициатором запроса работы."
        }
        actions={
          <Link href="/ems/me/work" className="text-sm text-amber-300 no-underline hover:underline">
            Мои отчёты о работе
          </Link>
        }
      />
      {Object.values(dash).some(Boolean) ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <Counter label="Брифинги на проверке" value={dash.briefing} href="?kind=briefing&tab=waiting" />
          <Counter label="Ответы на проверке" value={dash.answers} href="?kind=request&tab=waiting" />
          <Counter label="Ждут ответа" value={dash.waiting} href="?kind=request&tab=requests&phase=waiting" />
          <Counter
            label="Нет ответа в срок"
            value={dash.overdue}
            href="?kind=request&tab=requests&phase=overdue"
          />
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Отчётов на проверке и запросов без ответа нет.</p>
      )}
      <div role="tablist" aria-label="Вид отчёта" className="flex flex-wrap gap-1">
        {(["briefing", "request"] as const).map((k) => (
          <Link
            key={k}
            role="tab"
            aria-selected={k === kind}
            href={`?kind=${k}`}
            className={cn(
              "inline-flex h-8 items-center rounded-full px-3 text-sm no-underline",
              k === kind
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-secondary-foreground hover:bg-ink-700",
            )}
          >
            {WORK_KIND_TITLE[k]}
          </Link>
        ))}
      </div>
      <TabsRow label="Вкладки">
        {tabs.map((t) => (
          <Link
            key={t}
            href={`?kind=${kind}&tab=${t}`}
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
      {body}
    </>
  );
}
