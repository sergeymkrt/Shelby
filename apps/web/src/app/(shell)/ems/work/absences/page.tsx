import { ABSENCE_KIND_TITLE, ABSENCE_KINDS, ABSENCE_PHASE_TITLE, EMS_DEPARTMENTS } from "@shelby/core/site";
import {
  absenceDashboard,
  type EmsAbsenceRow,
  listEmsAbsenceApprovals,
  listEmsAbsences,
} from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { AbsenceTable } from "@/components/absences/absence-table";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { absenceAccess, absenceRights } from "@/lib/absences";
import { getDb } from "@/lib/db";
import { pageByPath } from "@/lib/pages";
import { getViewer, type Viewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Отпуска и перерывы" };

type Search = {
  tab?: string;
  q?: string;
  dept?: string;
  kind?: string;
  phase?: string;
  from?: string;
  to?: string;
};

const TABS = { attention: "Ждут решения", now: "Сейчас отсутствуют", registry: "Реестр" } as const;
type Tab = keyof typeof TABS;

const PHASES: Record<string, string> = {
  open: "Текущие и будущие",
  pending: ABSENCE_PHASE_TITLE.pending,
  upcoming: ABSENCE_PHASE_TITLE.upcoming,
  active: ABSENCE_PHASE_TITLE.active,
  archive: "Архив",
  finished: ABSENCE_PHASE_TITLE.finished,
  rejected: ABSENCE_PHASE_TITLE.rejected,
  cancelled: ABSENCE_PHASE_TITLE.cancelled,
  all: "Все",
};

const field =
  "h-9 rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

function mskDay(v: string | undefined, plusDays = 0): Date | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const t = Date.parse(`${v}T00:00:00+03:00`);
  return Number.isNaN(t) ? undefined : new Date(t + plusDays * 86_400_000);
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{title}</h2>
      {children}
    </section>
  );
}

function Counter({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link
      href={href}
      className="grid gap-1 rounded-lg border bg-muted p-4 text-foreground no-underline hover:border-primary/50"
    >
      <span className="overline text-[11px] text-muted-foreground">{label}</span>
      <span className="font-display text-2xl font-semibold">{value}</span>
    </Link>
  );
}

/** Заявки, которые человек может решить: обычные — рассматривающим, отпуск HighStaff — у кого есть согласование. */
async function decidable(viewer: Viewer, rows: EmsAbsenceRow[]) {
  const approvals = await listEmsAbsenceApprovals(
    getDb(),
    rows.map((r) => r.id),
  );
  const out: EmsAbsenceRow[] = [];
  for (const a of rows) {
    const access = await absenceAccess(
      viewer,
      a,
      approvals.filter((x) => x.absenceId === a.id),
    );
    if (a.status === "pending" ? access.decide : access.reject) out.push(a);
  }
  return out;
}

/**
 * Г5б «Отпуска и перерывы»: ждущие решения (заявки и продления), кто отсутствует сейчас, реестр
 * с архивом как фильтром. Видно по §7.4: HAD — все отделы, HighStaff — свой; куратор и CD/DCD
 * видят отпуска HighStaff, которые согласуют.
 */
export default async function AbsencesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/absences");
  if (!viewer.discordId || !viewer.actor)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const rights = await absenceRights(viewer);
  const db = getDb();
  const departments = rights.all ? undefined : rights.view;
  const [pendingAll, extensionsAll] = await Promise.all([
    listEmsAbsences(db, { phase: "pending", limit: 200 }),
    listEmsAbsences(db, { extension: true, limit: 200 }),
  ]);
  const [pending, extensions] = await Promise.all([
    decidable(viewer, pendingAll),
    decidable(viewer, extensionsAll),
  ]);
  if (!rights.view.length && !pending.length && !extensions.length)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const sp = await searchParams;
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => t === "attention" || rights.view.length > 0);
  const tab: Tab = tabs.includes(sp.tab as Tab) ? (sp.tab as Tab) : tabs[0]!;

  let body: React.ReactNode;
  if (tab === "attention") {
    // Остальные видимые заявки (и свои: по своему решает другой), чтобы список сходился со счётчиками.
    const mine = new Set([...pending, ...extensions].map((a) => a.id));
    const others = [...pendingAll, ...extensionsAll].filter(
      (a) => !mine.has(a.id) && (!departments || departments.includes(a.department)),
    );
    body = (
      <>
        <Section title="Заявки">
          <AbsenceTable rows={pending} empty="Заявок, которые ждут вашего решения, нет." />
        </Section>
        <Section title="Продления">
          <AbsenceTable rows={extensions} empty="Запросов на продление, которые ждут вашего решения, нет." />
        </Section>
        {others.length ? (
          <Section title="Ждут решения других">
            <AbsenceTable rows={others} empty="" />
          </Section>
        ) : null}
      </>
    );
  } else if (tab === "now") {
    const rows = await listEmsAbsences(db, { phase: "active", departments, limit: 200 });
    body = <AbsenceTable rows={rows} empty="Сейчас все на месте." />;
  } else {
    const phase = sp.phase && sp.phase in PHASES ? sp.phase : "open";
    const dept = sp.dept === "none" ? "" : EMS_DEPARTMENTS.find((d) => d === sp.dept);
    const rows = await listEmsAbsences(db, {
      phase: phase === "all" ? undefined : phase,
      departments:
        dept === undefined ? departments : departments && !departments.includes(dept) ? [] : [dept],
      kind: ABSENCE_KINDS.find((k) => k === sp.kind),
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
            Вид
            <select name="kind" defaultValue={sp.kind ?? ""} className={field}>
              <option value="">Все</option>
              {ABSENCE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {ABSENCE_KIND_TITLE[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Статус
            <select name="phase" defaultValue={phase} className={field}>
              {Object.entries(PHASES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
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
        <AbsenceTable rows={rows} empty="Ничего не нашли." />
      </>
    );
  }

  const dash = rights.view.length ? await absenceDashboard(db, departments) : null;

  return (
    <>
      <PageHead
        title={page.title}
        lead="Перерывы действуют сразу — HAD может отклонить. Отпуска рассматривает HAD; отпуск HighStaff — сначала куратор отдела, потом CD/DCD."
        actions={
          <Link href="/ems/me/absences" className="text-sm text-amber-300 no-underline hover:underline">
            Мои отпуска
          </Link>
        }
      />
      {dash ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Counter label="На рассмотрении" value={dash.pending} href="?tab=attention" />
          <Counter label="Продления" value={dash.extensions} href="?tab=attention" />
          <Counter label="Отсутствуют сейчас" value={dash.active} href="?tab=now" />
        </div>
      ) : null}
      <nav aria-label="Вкладки" className="flex flex-wrap gap-1 border-b">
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
          </Link>
        ))}
      </nav>
      {body}
    </>
  );
}
