import {
  canOpen,
  canRequest,
  isPunishmentOverdue,
  PUNISHMENT_ARCHIVE,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_REQUEST_KINDS,
  PUNISHMENT_REQUEST_STATUS_TITLE,
  PUNISHMENT_REQUEST_TITLE,
  PUNISHMENT_STATUS_TITLE,
  type PunishmentKind,
  type PunishmentRequestKind,
  type PunishmentStatus,
  recordTrack,
  workoffNote,
} from "@shelby/core/site";
import { type EmsPunishmentRow, listEmsPunishmentRequests, listEmsPunishments } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { EvidenceView } from "@/components/discipline/evidence-view";
import { kindLine, PunishmentBadge } from "@/components/discipline/punishment-table";
import { RequestForm } from "@/components/discipline/request-form";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk, formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { currentPunishmentRules } from "@/lib/punishments";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Моя дисциплина" };

/**
 * В7 «Моя дисциплина»: только свои взыскания — действующие (ступень, статья, причина, доказательства,
 * срок и что отработать), отработка и обжалование; ниже — снятые и аннулированные. Проекты, которые ещё
 * не одобрены, сотрудник не видит.
 */
export default async function MyDisciplinePage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/discipline");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const db = getDb();
  const [active, archive, { rules }] = await Promise.all([
    listEmsPunishments(db, { subjectId: viewer.discordId, statuses: ["active"] }),
    listEmsPunishments(db, {
      subjectId: viewer.discordId,
      statuses: PUNISHMENT_ARCHIVE.filter((s) => s !== "withdrawn"),
    }),
    currentPunishmentRules(),
  ]);
  const requests = new Map(
    await Promise.all(active.map(async (p) => [p.id, await listEmsPunishmentRequests(db, p.id)] as const)),
  );

  const card = (p: EmsPunishmentRow) => {
    const reqs = requests.get(p.id) ?? [];
    const open = new Set(reqs.filter((r) => r.status === "pending").map((r) => r.kind));
    const kinds = PUNISHMENT_REQUEST_KINDS.filter((k) => !open.has(k) && !canRequest(p, k));
    const note = p.final ? null : workoffNote(rules, recordTrack(p), p.step);
    const overdue = isPunishmentOverdue(p);
    return (
      <article key={p.id} className="grid gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="m-0 font-display text-lg font-semibold">
            №{p.id} · {kindLine(p, rules)}
          </h3>
          <PunishmentBadge p={p} />
          <span className="ml-auto font-mono text-xs text-muted-foreground">
            {formatMskDay(p.activatedAt ?? p.createdAt)}
          </span>
        </div>
        <p className="m-0 text-sm text-muted-foreground">
          {[p.articleNumber ? `Статья ${p.articleNumber}` : null, p.department || null]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <RichText text={p.reason} />
        <EvidenceView json={p.evidence} />
        {p.final ? (
          <p className="m-0 text-[15px] text-ems-foreground">
            Предел выговоров: {rules.finalMeasure[recordTrack(p)]}. Отработки нет.
          </p>
        ) : p.dueAt ? (
          <p className={`m-0 text-[15px] ${overdue ? "text-ems-foreground" : ""}`}>
            {overdue ? "Срок отработки истёк" : "Отработать до"} {formatMsk(p.dueAt)} МСК.
          </p>
        ) : null}
        {note ? (
          <RichText text={`Что отработать: ${note}`} className="text-sm text-muted-foreground" />
        ) : null}
        {reqs.length ? (
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {reqs.map((r) => (
              <li key={r.id}>
                {PUNISHMENT_REQUEST_TITLE[r.kind as PunishmentRequestKind]} от {formatMskDay(r.createdAt)}:{" "}
                <span className="text-muted-foreground">
                  {PUNISHMENT_REQUEST_STATUS_TITLE[r.status] ?? r.status}
                  {r.comment ? ` — ${r.comment}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <RequestForm punishmentId={p.id} kinds={kinds} />
      </article>
    );
  };

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Моя служба" }, { label: page.title }]}
        title={page.title}
        lead="Ваши действующие взыскания, отработка и обжалование. Отработку проверяет HighStaff HAD; обжалование рассматривает HighStaff HAD — не тот, кто выдал."
        actions={
          <Link href="/ems/charter" className="text-sm text-amber-300 no-underline hover:underline">
            Устав
          </Link>
        }
      />
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Действующие</h2>
        {active.length ? active.map(card) : <p className="m-0 text-[15px]">У вас нет активных взысканий.</p>}
      </section>
      {archive.length ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">
            Снятые и аннулированные
          </h2>
          <ul className="m-0 grid list-none gap-0 divide-y rounded-lg border p-0">
            {archive.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 px-4 py-3 text-sm">
                <span className="font-medium">
                  №{p.id} · {PUNISHMENT_KIND_TITLE[p.kind as PunishmentKind] ?? p.kind}
                </span>
                <span className="text-muted-foreground">
                  {PUNISHMENT_STATUS_TITLE[p.status as PunishmentStatus]}
                  {p.closeComment ? ` — ${p.closeComment}` : ""}
                </span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">
                  {p.closedAt ? formatMskDay(p.closedAt) : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
