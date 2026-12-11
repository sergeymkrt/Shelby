import {
  EMS_DEPARTMENTS,
  PUNISHMENT_ARCHIVE,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_KINDS,
  PUNISHMENT_REQUEST_TITLE,
  type PunishmentRequestKind,
} from "@shelby/core/site";
import {
  getEmsPunishment,
  listCharter,
  listEmsPunishments,
  listPendingPunishmentRequests,
  punishmentDashboard,
} from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { type ArticleChoice, PunishmentForm } from "@/components/discipline/punishment-form";
import { PunishmentTable } from "@/components/discipline/punishment-table";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import {
  currentPunishmentRules,
  disciplineRights,
  issuesToSenior,
  punishmentAccess,
  punishableEmployees,
} from "@/lib/punishments";
import { getViewer } from "@/lib/viewer";
import { TabsRow } from "@/components/tabs-row";

export const metadata: Metadata = { title: "Дисциплина" };

type Search = {
  tab?: string;
  /** Выбрать сотрудника в форме выдачи (из контроля работы). */
  subject?: string;
  /** Следующее взыскание после просроченного (№134): из него сотрудник, отдел и статья. */
  next?: string;
  q?: string;
  dept?: string;
  status?: string;
  kind?: string;
  article?: string;
  from?: string;
  to?: string;
};

const TABS = {
  attention: "Требует внимания",
  registry: "Реестр",
  mine: "Мои проекты",
  new: "Выдать взыскание",
  mass: "Массовое взыскание",
} as const;
type Tab = keyof typeof TABS;

const STATUS_FILTER: Record<string, { title: string; statuses: readonly string[] }> = {
  current: { title: "Действуют и ждут", statuses: ["pending", "active"] },
  active: { title: "Действуют", statuses: ["active"] },
  pending: { title: "На одобрении", statuses: ["pending"] },
  rejected: { title: "Проект отклонён", statuses: ["rejected"] },
  archive: { title: "Архив", statuses: PUNISHMENT_ARCHIVE },
  all: { title: "Все", statuses: [] },
};

const field =
  "h-9 rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

function mskDay(v: string | undefined, plusDays = 0): Date | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const t = Date.parse(`${v}T00:00:00+03:00`);
  return Number.isNaN(t) ? undefined : new Date(t + plusDays * 86_400_000);
}

/** Текст статьи без разметки ✎ — для подстановки в причину. */
const plain = (s: string) =>
  s
    .replace(/\*\*|__|_|\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

function Counter({
  label,
  value,
  href,
  alert,
}: {
  label: string;
  value: number;
  href: string;
  alert?: boolean;
}) {
  return (
    <Link
      href={href}
      className="grid grid-cols-[minmax(0,1fr)] content-between gap-1 rounded-lg border bg-muted p-3 text-foreground sm:p-4 no-underline hover:border-primary/50"
    >
      <span className="eyebrow text-[11px] text-muted-foreground">{label}</span>
      <span
        className={cn("font-display text-2xl font-semibold", alert && value ? "text-ems-foreground" : "")}
      >
        {value}
      </span>
    </Link>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Г5а «Дисциплина»: дашборд, требующее внимания (проекты на одобрении, отработки и обжалования,
 * просрочки, предел), реестр с архивом как фильтром, свои проекты, выдача и массовое взыскание.
 * Видно то, что разрешает §7.4: HAD — все отделы, HighStaff и инструкторы — свой.
 */
export default async function DisciplinePage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/discipline");
  const rights = await disciplineRights(viewer);
  if (!viewer.discordId || (!rights.view.length && !rights.create.length))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const sp = await searchParams;
  const canIssue = rights.issue.length > 0;
  const canWrite = rights.create.length > 0 || canIssue;
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) =>
    t === "attention" || t === "registry" ? rights.view.length > 0 : canWrite,
  );
  const tab: Tab = tabs.includes(sp.tab as Tab) ? (sp.tab as Tab) : tabs[0]!;
  const departments = rights.all ? undefined : rights.view;
  const db = getDb();
  const { rules } = await currentPunishmentRules();
  const keep = (patch: Partial<Search>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) q.set(k, v);
    return `?${q.toString()}`;
  };

  let body: React.ReactNode;
  if (tab === "attention") {
    const [pending, requests, overdue, finals] = await Promise.all([
      listEmsPunishments(db, { statuses: ["pending"], departments }),
      listPendingPunishmentRequests(db, departments),
      listEmsPunishments(db, { overdue: true, departments }),
      listEmsPunishments(db, { final: true, departments }),
    ]);
    // Блоки — только те, где что-то есть: нули видны в счётчиках.
    const any = pending.length + requests.length + overdue.length + finals.length > 0;
    body = any ? (
      <>
        {pending.length ? (
          <Section title="Ждут одобрения">
            <PunishmentTable rows={pending} rules={rules} empty="" />
          </Section>
        ) : null}
        {requests.length ? (
          <Section title="Отработки и обжалования">
            <ul className="m-0 grid list-none gap-0 divide-y rounded-lg border p-0">
              {requests.map(({ request: r, punishment: p }) => (
                <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
                  <span className="font-medium">
                    {PUNISHMENT_REQUEST_TITLE[r.kind as PunishmentRequestKind]}
                  </span>
                  <Link href={`/ems/work/discipline/${p.id}`}>
                    №{p.id} — {p.subjectName}
                  </Link>
                  <span className="text-muted-foreground">{p.department || "без отдела"}</span>
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    {formatMsk(r.createdAt)} МСК
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {overdue.length ? (
          <Section title="Просрочена отработка">
            <PunishmentTable rows={overdue} rules={rules} empty="" />
          </Section>
        ) : null}
        {finals.length ? (
          <Section title="Предел выговоров — итоговая мера">
            <PunishmentTable rows={finals} rules={rules} empty="" />
          </Section>
        ) : null}
      </>
    ) : (
      <p className="m-0 text-sm text-muted-foreground">Ничего не ждёт внимания.</p>
    );
  } else if (tab === "registry") {
    const status = sp.status && sp.status in STATUS_FILTER ? sp.status : "current";
    const dept = sp.dept === "none" ? "" : EMS_DEPARTMENTS.find((d) => d === sp.dept);
    const rows = await listEmsPunishments(db, {
      statuses: STATUS_FILTER[status]!.statuses,
      departments:
        dept === undefined ? departments : departments && !departments.includes(dept) ? [] : [dept],
      kind: PUNISHMENT_KINDS.find((k) => k === sp.kind),
      article: sp.article?.trim() || undefined,
      q: sp.q,
      from: mskDay(sp.from),
      to: mskDay(sp.to, 1),
      limit: 200,
    });
    body = (
      <>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value="registry" />
          <label className="grid gap-1 text-xs text-muted-foreground">
            Сотрудник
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
              <option value="none">Без отдела</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Статус
            <select name="status" defaultValue={status} className={field}>
              {Object.entries(STATUS_FILTER).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.title}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Вид
            <select name="kind" defaultValue={sp.kind ?? ""} className={field}>
              <option value="">Все</option>
              {PUNISHMENT_KINDS.filter((k) => k !== "strict2").map((k) => (
                <option key={k} value={k}>
                  {PUNISHMENT_KIND_TITLE[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Статья
            <input
              name="article"
              defaultValue={sp.article ?? ""}
              placeholder="3.1"
              className={cn(field, "w-20")}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            С
            <input type="date" name="from" defaultValue={sp.from ?? ""} className={field} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            по
            <input type="date" name="to" defaultValue={sp.to ?? ""} className={field} />
          </label>
          <button
            type="submit"
            className="h-9 rounded-md bg-secondary px-4 text-sm text-secondary-foreground hover:bg-ink-700"
          >
            Показать
          </button>
          <Link href="?tab=registry" className="h-9 px-2 text-sm leading-9 text-muted-foreground">
            Сбросить
          </Link>
        </form>
        <PunishmentTable rows={rows} rules={rules} empty="Ничего не нашли." />
      </>
    );
  } else if (tab === "mine") {
    const rows = await listEmsPunishments(db, { authorId: viewer.discordId, limit: 200 });
    body = (
      <PunishmentTable
        rows={rows}
        rules={rules}
        empty="Вы ещё не создавали взысканий. Отклонённый проект можно исправить и отправить снова из его карточки."
      />
    );
  } else {
    const nextId = Number(sp.next);
    const [employees, charter, found] = await Promise.all([
      punishableEmployees(viewer),
      listCharter(db),
      tab === "new" && Number.isSafeInteger(nextId) && nextId > 0 ? getEmsPunishment(db, nextId) : null,
    ]);
    const previous = found && (await punishmentAccess(viewer, found)).view ? found : null;
    const articles: ArticleChoice[] = charter.articles.map((a) => ({
      id: a.id,
      number: a.number,
      title: a.title,
      text: plain(a.body).slice(0, 1500),
    }));
    body = (
      <PunishmentForm
        employees={employees}
        articles={articles}
        create={rights.create}
        issue={rights.issue}
        issueSenior={issuesToSenior(viewer)}
        mode={{ kind: tab === "mass" ? "mass" : "new" }}
        preset={previous?.subjectId ?? sp.subject}
        presetDepartment={previous?.department}
        presetArticle={previous?.articleId}
      />
    );
  }

  const dash = rights.view.length ? await punishmentDashboard(db, departments) : null;

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead="Строгий выговор, переаттестация, увольнение. Проект одобряет старший состав HAD, старшему составу — CD/DCD; старший состав HAD выдаёт остальным сразу, принимает отработку и рассматривает обжалование."
        actions={
          <Link href="/ems/charter" className="text-sm text-amber-300 no-underline hover:underline">
            Устав
          </Link>
        }
      />
      {dash && !Object.values(dash).some(Boolean) ? (
        <p className="m-0 text-sm text-muted-foreground">Действующих взысканий и открытых дел нет.</p>
      ) : dash ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
          <Counter label="Действуют" value={dash.active} href="?tab=registry&status=active" />
          <Counter label="Ждут одобрения" value={dash.pending} href="?tab=attention" />
          <Counter label="Отработки и обжалования" value={dash.requests} href="?tab=attention" />
          <Counter label="Просрочено" value={dash.overdue} href="?tab=attention" alert />
          <Counter label="На пределе" value={dash.final} href="?tab=attention" alert />
        </div>
      ) : null}
      <TabsRow label="Вкладки">
        {tabs.map((t) => (
          <Link
            key={t}
            href={keep({
              tab: t,
              ...(t !== "registry"
                ? { q: "", dept: "", status: "", kind: "", article: "", from: "", to: "" }
                : {}),
            })}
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
