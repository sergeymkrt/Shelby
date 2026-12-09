import {
  canOpen,
  EMS_POSITION_TITLE,
  type EmsPosition,
  STAFF_EVENT_TITLE,
  STAFF_FORM_KIND_TITLE,
  STAFF_FORM_REVIEWERS,
  type StaffEventKind,
  SUBMISSION_STATUS_TITLE,
  type SubmissionStatus,
} from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { AnswersView } from "@/components/forms/answers-view";
import { StatusBadge } from "@/components/forms/status-badge";
import { AppointmentForm, ExecuteTransferForm } from "@/components/personnel/personnel-forms";
import { RankRoster } from "@/components/ranks/rank-roster";
import { CopyCommand } from "@/components/reports/copy-command";
import { PageHead } from "@/components/shell/page-head";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { personnelView, positionApplications } from "@/lib/personnel";
import { executeInternTransfer, executeStaffTransfer, recordAppointment } from "@/lib/personnel-actions";
import { employeeOptions } from "@/lib/punishments";
import { canManageRanks, rankRoster } from "@/lib/ranks";
import { getViewer, initialsOf } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";
import { TabsRow } from "@/components/tabs-row";

export const metadata: Metadata = { title: "Кадровые действия" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const link = "text-amber-300 no-underline hover:underline";

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <div className="grid gap-1">
        <h2 className={h2}>{title}</h2>
        {hint ? <p className="m-0 text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

const TABS = {
  todo: "Ждут действий",
  positions: "На должности",
  ranks: "Ранги",
  appoint: "Назначения",
  history: "Журнал",
} as const;
type Tab = keyof typeof TABS;

const eventText = (e: {
  kind: string;
  departmentFrom: string;
  departmentTo: string;
  position: string | null;
}) => {
  const pos = e.position
    ? `${EMS_POSITION_TITLE[e.position as EmsPosition] ?? e.position} ${e.departmentTo}`
    : "";
  if (e.kind === "transfer") return `${e.departmentFrom || "—"} → ${e.departmentTo || "—"}`;
  if (e.kind === "transfer_out") return "из EMS";
  return pos;
};

/**
 * Д5 «Кадровые действия»: кадровые заявления на рассмотрении, заявления на должности по вакансиям (№89), одобренные переводы с командой `/перевод`
 * и ссылкой на кадровый аудит, назначения и снятия (§7.3), ранги и журнал со сверкой ролей Discord — по
 * вкладкам, каждый видит доступные ему.
 */
export default async function PersonnelPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/personnel");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const me = viewer.discordId;
  const now = new Date();

  const [view, ranks, positions] = await Promise.all([
    personnelView(viewer),
    canManageRanks(viewer),
    positionApplications(viewer),
  ]);
  const [people, roster] = await Promise.all([
    view.appoint ? employeeOptions() : [],
    ranks ? rankRoster(viewer) : [],
  ]);

  const head = (
    <PageHead
      crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
      title={page.title}
      lead="При назначении и снятии роли в Discord меняет бот; расхождения видны в журнале."
    />
  );
  const nothing =
    !positions.length &&
    !view.queue.length &&
    !view.executions.length &&
    !view.appoint &&
    !ranks &&
    !view.history.length;
  if (nothing)
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт старшему составу и руководству."
      />
    );

  const todo = view.queue.length + view.executions.length;
  const waiting = positions.reduce((n, g) => n + g.waiting, 0);
  const counts: Partial<Record<Tab, number>> = { todo, positions: waiting };
  const shown: Record<Tab, boolean> = {
    todo: true,
    positions: positions.length > 0,
    ranks,
    appoint: view.appoint,
    history: view.history.length > 0,
  };
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => shown[t]);
  const asked = (await searchParams).tab;
  const tab = tabs.find((t) => t === asked);
  // Вкладка — в адресе: иначе после последнего действия страница сама перескочила бы на другую.
  if (!tab) redirect(`${page.path}?tab=${todo ? "todo" : (tabs[1] ?? "todo")}`);

  return (
    <>
      {head}

      <TabsRow label="Вкладки">
        {tabs.map((t) => (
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
            {counts[t] ? <span className="ml-1.5 font-mono text-primary">{counts[t]}</span> : null}
          </Link>
        ))}
      </TabsRow>

      {tab === "todo" && !todo ? (
        <p className="m-0 text-sm text-muted-foreground">Ничего не ждёт действий.</p>
      ) : null}

      {tab === "todo" && view.queue.length ? (
        <Card title={`Кадровые заявления (${view.queue.length})`}>
          <ul className="m-0 grid list-none divide-y p-0">
            {view.queue.map((q) => (
              <li
                key={q.id}
                className="row-link flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm first:pt-0 last:pb-0 hover:bg-accent/40"
              >
                <Link href={q.link} className={cn("row-link-main", link)}>
                  {STAFF_FORM_KIND_TITLE[q.kind]} №{q.id}
                </Link>
                <span className="font-semibold">{q.authorName}</span>
                {q.department ? <span className="text-muted-foreground">→ {q.department}</span> : null}
                {q.subjectName ? <span className="text-muted-foreground">помог: {q.subjectName}</span> : null}
                {q.rank !== null ? (
                  <span className="font-mono text-muted-foreground">{q.rank} ранг</span>
                ) : null}
                <span className="font-mono text-muted-foreground">{formatMsk(q.createdAt)}</span>
                <span>{SUBMISSION_STATUS_TITLE[q.status as SubmissionStatus] ?? q.status}</span>
                {q.decide ? null : (
                  <span className="text-xs text-muted-foreground" title={STAFF_FORM_REVIEWERS[q.kind]}>
                    только просмотр
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {tab === "positions"
        ? positions.map((g) => (
            <section key={g.vacancy} id={encodeURIComponent(g.vacancy)} className={cn(card, "scroll-mt-20")}>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className={h2}>{g.vacancy}</h2>
                <span className="text-sm text-muted-foreground">
                  заявлений {g.list.length}, ждут решения {g.waiting}
                  {g.open ? "" : " · вакансия закрыта"}
                </span>
              </div>
              <div className="grid divide-y">
                {g.list.map((x) => (
                  <details key={x.id} className="py-2 first:pt-0 last:pb-0">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="font-semibold">{x.authorName}</span>
                      {x.rank !== null ? (
                        <span className="font-mono text-muted-foreground">{x.rank} ранг</span>
                      ) : null}
                      <span className="font-mono text-muted-foreground">{formatMsk(x.createdAt)}</span>
                      <StatusBadge status={x.status} />
                      <Link href={x.link} className={cn(link, "ml-auto")}>
                        Заявление №{x.id}
                      </Link>
                    </summary>
                    <div className="mt-3 rounded-lg border p-4">
                      <AnswersView schema={x.schema} answers={x.answers} />
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))
        : null}

      {tab === "todo" && view.executions.length ? (
        <Card
          title={`Ждут исполнения (${view.executions.length})`}
          hint="Одобренные переводы и интерны, получившие 3 ранг: выполните команду кадрового бота, вставьте ссылку на сообщение кадрового аудита."
        >
          <ul className="m-0 grid list-none gap-4 p-0">
            {view.executions.map((x) => (
              <li
                key={x.submissionId ?? x.userId}
                className="grid gap-2 border-t pt-3 first:border-t-0 first:pt-0"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
                  <span className="font-semibold">{x.userName}</span>
                  <span>{x.kind === "transfer" ? `${x.from || "—"} → ${x.to}` : "перевод из EMS"}</span>
                  {x.submissionId === null ? (
                    <span className="text-muted-foreground">интерн получил 3 ранг</span>
                  ) : x.link ? (
                    <Link href={x.link} className={link}>
                      заявление №{x.submissionId}
                    </Link>
                  ) : null}
                  {x.decidedAt ? (
                    <span className="font-mono text-muted-foreground">
                      {x.submissionId === null ? "" : "одобрено "}
                      {formatMsk(x.decidedAt)}
                    </span>
                  ) : null}
                </div>
                {x.command ? <CopyCommand command={x.command} /> : null}
                <ExecuteTransferForm
                  submit={
                    x.submissionId === null
                      ? executeInternTransfer.bind(null, x.userId)
                      : executeStaffTransfer.bind(null, x.submissionId)
                  }
                />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {tab === "appoint" ? (
        <Card
          title="Назначение и снятие"
          hint="Запишите действие со ссылкой на кадровый аудит — роли в Discord поменяет бот."
        >
          <AppointmentForm
            employees={people
              .filter((p) => p.discordId !== me)
              .map((p) => ({
                discordId: p.discordId,
                name: p.name,
                staticId: p.staticId,
                departments: p.departments,
              }))}
            submit={recordAppointment}
          />
        </Card>
      ) : null}

      {tab === "ranks" ? (
        <RankRoster
          people={roster.map(({ dueAt, ...p }) => ({
            ...p,
            initials: initialsOf(p.name),
            due: dueAt ? { at: formatMsk(dueAt), overdue: dueAt < now } : null,
          }))}
        />
      ) : null}

      {tab === "history" ? (
        <section className="grid gap-2">
          <p className="m-0 text-sm text-muted-foreground">
            Последние 100. «Роли» — совпадают ли роли в Discord с записью.
          </p>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full border-collapse text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Дата</th>
                  <th className="px-3 py-2 font-medium">Сотрудник</th>
                  <th className="px-3 py-2 font-medium">Действие</th>
                  <th className="px-3 py-2 font-medium">Аудит</th>
                  <th className="px-3 py-2 font-medium">Роли</th>
                </tr>
              </thead>
              <tbody>
                {view.history.map((e) => (
                  <tr key={e.id} className="border-t bg-card align-top">
                    <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">
                      {formatMsk(e.createdAt)}
                    </td>
                    <td className="px-3 py-2 font-semibold">{e.userName}</td>
                    <td className="px-3 py-2">
                      {STAFF_EVENT_TITLE[e.kind as StaffEventKind] ?? e.kind}: {eventText(e)}
                      {e.note ? (
                        <span className="block text-xs text-muted-foreground">
                          <RichLine text={e.note} />
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      {e.auditLink ? (
                        <a href={e.auditLink} target="_blank" rel="noreferrer" className={link}>
                          Открыть
                        </a>
                      ) : (
                        <span className="text-muted-foreground">через сайт</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {e.mismatch.length ? (
                        <span className="text-ems-foreground">⚠ {e.mismatch.join("; ")}</span>
                      ) : (
                        <span className="text-success">сходятся</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
