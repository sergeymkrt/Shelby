import {
  ABSENCE_SLOT_TITLE,
  BREAK_MAX_MINUTES,
  absencePhase,
  canOpen,
  isAbsenceKind,
  toMskLocal,
} from "@shelby/core/site";
import { type EmsAbsenceRow, listEmsAbsences } from "@shelby/db/site";
import type { Metadata } from "next";
import { AbsenceForm } from "@/components/absences/absence-form";
import { AbsenceBadge, absenceKind, absenceLength, absencePeriod } from "@/components/absences/absence-table";
import { AbsenceOwnActions } from "@/components/absences/own-actions";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { cancelAbsence, endAbsence, extendAbsence } from "@/lib/absence-actions";
import { absenceProfile, absenceRouteOf, currentAbsenceRules } from "@/lib/absences";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Мои отпуска и перерывы" };

/**
 * В8 «Мои отпуска и перерывы»: подать перерыв или отпуск, свои текущие (отменить, завершить досрочно,
 * продлить) и архив. Время — МСК.
 */
export default async function MyAbsencesPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const initialKind = isAbsenceKind(kind) ? kind : undefined;
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/absences");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const db = getDb();
  const [open, archive, { rules }] = await Promise.all([
    listEmsAbsences(db, { subjectId: viewer.discordId, phase: "open" }),
    listEmsAbsences(db, { subjectId: viewer.discordId, phase: "archive", limit: 50 }),
    currentAbsenceRules(),
  ]);
  const now = new Date();

  const card = (a: EmsAbsenceRow) => {
    const phase = absencePhase(a, now);
    return (
      <article key={a.id} className="grid gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="m-0 font-display text-lg font-semibold">
            №{a.id} · {absenceKind(a.kind)}
          </h3>
          <AbsenceBadge a={a} now={now} />
          <span className="ml-auto font-mono text-xs text-muted-foreground">
            {absencePeriod(a)} МСК{absenceLength(a) ? ` · ${absenceLength(a)}` : ""}
          </span>
        </div>
        {a.reason ? <RichText text={a.reason} /> : null}
        {a.pendingEndsAt ? (
          <p className="m-0 text-sm text-muted-foreground">
            Запрошено продление до {formatMsk(a.pendingEndsAt)} МСК — ждёт решения.
          </p>
        ) : null}
        <AbsenceOwnActions
          cancel={phase === "pending" || phase === "upcoming" ? cancelAbsence.bind(null, a.id) : undefined}
          end={phase === "active" ? endAbsence.bind(null, a.id) : undefined}
          extend={
            (phase === "active" || phase === "upcoming") && !a.pendingEndsAt
              ? extendAbsence.bind(null, a.id)
              : undefined
          }
          extendFrom={toMskLocal(a.endsAt)}
          extendLabel={a.kind === "break" ? "Продлить" : "Запросить продление"}
        />
      </article>
    );
  };

  const profile = await absenceProfile(viewer);
  const route = profile ? (await absenceRouteOf(profile)).route : [];

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Моя служба" }, { label: page.title }]}
        title={page.title}
        lead="Перерыв короче часа действует сразу, от часа до двух — после одобрения HAD. IC- и OOC-отпуск — после одобрения; кто одобряет, зависит от должности."
      />
      {viewer.actor?.employee ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Подать</h2>
          <AbsenceForm
            key={initialKind}
            initialKind={initialKind}
            presets={rules.breakPresets.filter((m) => m <= BREAK_MAX_MINUTES)}
            note={rules.note}
            route={route.map((s) => ABSENCE_SLOT_TITLE[s]).join(", затем ")}
          />
        </section>
      ) : null}
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Текущие и будущие</h2>
        {open.length ? open.map(card) : <p className="m-0 text-[15px]">Сейчас отсутствий нет.</p>}
      </section>
      {archive.length ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Архив</h2>
          <ul className="m-0 grid list-none gap-0 divide-y rounded-lg border p-0">
            {archive.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="font-medium">
                  №{a.id} · {absenceKind(a.kind)}
                </span>
                <AbsenceBadge a={a} now={now} />
                {a.decisionComment ? (
                  <span className="text-muted-foreground">
                    <RichLine text={a.decisionComment} />
                  </span>
                ) : null}
                <span className="ml-auto font-mono text-xs text-muted-foreground">{absencePeriod(a)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
