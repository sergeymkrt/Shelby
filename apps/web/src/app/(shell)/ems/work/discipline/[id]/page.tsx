import {
  PUNISHMENT_ACTION_TITLE,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_REQUEST_STATUS_TITLE,
  PUNISHMENT_REQUEST_TITLE,
  PUNISHMENT_TRACK_TITLE,
  type PunishmentKind,
  type PunishmentRequestKind,
  recordTrack,
  isPunishmentOverdue,
  workoffNote,
} from "@shelby/core/site";
import {
  getEmsMemberNames,
  getEmsPunishment,
  listCharter,
  listEmsPunishmentEvents,
  listEmsPunishmentRequests,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { CommentActions } from "@/components/discipline/comment-actions";
import { EvidenceView, parseEvidence } from "@/components/discipline/evidence-view";
import { PunishmentForm } from "@/components/discipline/punishment-form";
import { kindLine, PunishmentBadge } from "@/components/discipline/punishment-table";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import {
  cancelPunishment,
  decidePunishment,
  decidePunishmentRequest,
  withdrawPunishment,
} from "@/lib/punishment-actions";
import {
  currentPunishmentRules,
  disciplineRights,
  punishableEmployees,
  punishmentAccess,
} from "@/lib/punishments";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Взыскание", robots: { index: false, follow: false } };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px]">{children}</dd>
    </div>
  );
}

const plain = (s: string) =>
  s
    .replace(/\*\*|__|_|\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Карточка взыскания (Г5а): данные, доказательства, решения по правам, отработка и обжалование, история. */
export default async function PunishmentPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/discipline/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const p = await getEmsPunishment(db, id);
  if (!p) notFound();
  const access = await punishmentAccess(viewer, p);
  if (!access.view)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={`/ems/work/discipline/${id}`} />;
  // Сотрудник смотрит своё взыскание в В7: там отработка и обжалование.
  if (access.own && !access.author && !access.decide && !access.cancel && !access.workoff && !access.appeal)
    redirect("/ems/me/discipline");

  const [events, requests, { rules }] = await Promise.all([
    listEmsPunishmentEvents(db, id),
    listEmsPunishmentRequests(db, id),
    currentPunishmentRules(),
  ]);
  const names = await getEmsMemberNames(
    db,
    [
      p.authorId,
      p.decidedBy,
      p.closedBy,
      ...events.map((e) => e.actorId),
      ...requests.map((r) => r.reviewerId),
    ].filter((x): x is string => !!x),
  );
  const nameOf = (x: string | null) => (x ? (names.get(x) ?? x) : "—");
  const kind = PUNISHMENT_KIND_TITLE[p.kind as PunishmentKind] ?? p.kind;
  const note = p.status === "active" && !p.final ? workoffNote(rules, recordTrack(p), p.step) : null;
  const overdue = isPunishmentOverdue(p);
  const resubmit = access.author && p.status === "rejected";
  const form = resubmit
    ? await (async () => {
        const [employees, charter, rights] = await Promise.all([
          punishableEmployees(viewer),
          listCharter(db),
          disciplineRights(viewer),
        ]);
        return (
          <PunishmentForm
            employees={employees}
            articles={charter.articles.map((a) => ({
              id: a.id,
              number: a.number,
              title: a.title,
              text: plain(a.body).slice(0, 1500),
            }))}
            create={rights.create}
            issue={[]}
            mode={{
              kind: "resubmit",
              id,
              initial: {
                subjectId: p.subjectId,
                subjectName: p.subjectName,
                staticId: p.staticId,
                department: p.department,
                kind: p.kind,
                articleId: p.articleId,
                reason: p.reason,
                evidence: parseEvidence(p.evidence),
              },
            }}
          />
        );
      })()
    : null;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { label: "Служебное" },
          { href: "/ems/work/discipline", label: "Дисциплина" },
          { label: `№${p.id}` },
        ]}
        overline={`Взыскание №${p.id}`}
        title={`${kind} — ${p.subjectName}`}
        lead={
          <span className="flex flex-wrap items-center gap-2">
            <PunishmentBadge p={p} />
            <span className="font-mono text-xs">создано {formatMsk(p.createdAt)} МСК</span>
          </span>
        }
      />

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <dl className="m-0 grid gap-4 sm:grid-cols-4">
          <Row label="Сотрудник">
            {p.subjectName}
            {p.subjectId ? null : <span className="text-muted-foreground"> (вручную)</span>}
          </Row>
          <Row label="Static ID">
            <span className="font-mono">{p.staticId ?? "—"}</span>
          </Row>
          <Row label="Отдел">{p.department || "Без отдела"}</Row>
          <Row label="Категория">{PUNISHMENT_TRACK_TITLE[recordTrack(p)]}</Row>
          <Row label="Вид">{kindLine(p, rules)}</Row>
          <Row label="Статья">
            {p.articleNumber ? <Link href="/ems/charter">{p.articleNumber}</Link> : "—"}
          </Row>
          <Row label="Автор">{nameOf(p.authorId)}</Row>
          {p.decidedBy ? (
            <Row label={p.status === "rejected" ? "Отклонил" : "Одобрил / выдал"}>
              {nameOf(p.decidedBy)}
              {p.decidedAt ? (
                <span className="block font-mono text-xs text-muted-foreground">
                  {formatMsk(p.decidedAt)} МСК
                </span>
              ) : null}
            </Row>
          ) : null}
          {p.status === "active" && p.dueAt ? (
            <Row label="Отработать до">
              <span className={overdue ? "text-ems-foreground" : ""}>{formatMsk(p.dueAt)} МСК</span>
            </Row>
          ) : null}
          {p.closedBy ? <Row label="Закрыл">{nameOf(p.closedBy)}</Row> : null}
        </dl>
      </section>

      {p.final && p.status === "active" ? (
        <section className="grid gap-1 rounded-xl border border-ems-foreground/60 bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-ems-foreground">Предел выговоров</h2>
          <p className="m-0 text-[15px]">
            Отработки нет: {rules.finalMeasure[recordTrack(p)]}. Роли Discord сайт не меняет — выполните меру
            в игре и в Discord.
          </p>
        </section>
      ) : null}
      {overdue ? (
        <section className="grid gap-2 rounded-xl border border-ems-foreground/60 bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-ems-foreground">Срок отработки истёк</h2>
          <p className="m-0 text-[15px]">
            Следующее взыскание сайт сам не выдаёт: решите и выдайте его вручную.
          </p>
          {(await disciplineRights(viewer)).create.length ? (
            <Link href="/ems/work/discipline?tab=new" className="text-sm">
              Выдать следующее
            </Link>
          ) : null}
        </section>
      ) : null}
      {note ? (
        <section className="grid gap-1 rounded-xl border bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">
            Что отработать на {p.step} ступени
          </h2>
          <p className="m-0 text-[15px] whitespace-pre-line">{note}</p>
        </section>
      ) : null}

      <section className="grid gap-3 rounded-xl border bg-card p-5">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Причина</h2>
        <p className="m-0 text-[15px] whitespace-pre-line">{p.reason}</p>
        <EvidenceView json={p.evidence} />
      </section>

      {p.decisionComment ? (
        <section className="grid gap-1 rounded-xl border border-primary/40 bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">Комментарий к решению</h2>
          <p className="m-0 text-[15px] whitespace-pre-line">{p.decisionComment}</p>
        </section>
      ) : null}
      {p.closeComment ? (
        <section className="grid gap-1 rounded-xl border bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">Почему закрыто</h2>
          <p className="m-0 text-[15px] whitespace-pre-line">{p.closeComment}</p>
        </section>
      ) : null}

      {p.status === "pending" && access.decide ? (
        <section className="rounded-xl border bg-card p-5">
          <CommentActions
            title="Решение по проекту"
            placeholder="Что не так с проектом"
            actions={[
              { label: "Одобрить", run: decidePunishment.bind(null, id, true) },
              {
                label: "Отклонить",
                variant: "ems",
                needsComment: true,
                run: decidePunishment.bind(null, id, false),
              },
            ]}
          />
        </section>
      ) : null}
      {p.status === "pending" && !access.decide ? (
        <p className="m-0 text-sm text-muted-foreground">
          Решение принимает {access.senior ? "руководство — CD или DCD" : "HighStaff HAD, CD или DCD"}
          {access.author ? ". Свой проект автор не одобряет." : "."}
        </p>
      ) : null}
      {p.status === "active" && access.cancel ? (
        <section className="rounded-xl border bg-card p-5">
          <CommentActions
            title="Отменить взыскание"
            label="Причина отмены"
            actions={[
              {
                label: "Аннулировать",
                variant: "secondary",
                needsComment: true,
                confirm: "Аннулировать действующее взыскание? Это попадёт в журнал.",
                run: cancelPunishment.bind(null, id),
              },
            ]}
          />
        </section>
      ) : null}
      {access.author && (p.status === "pending" || p.status === "rejected") ? (
        <section className="rounded-xl border bg-card p-5">
          <CommentActions
            title="Мой проект"
            label="Комментарий (необязательно)"
            actions={[
              {
                label: p.status === "pending" ? "Отозвать с рассмотрения" : "Отозвать проект",
                variant: "ghost",
                confirm: "Отозвать проект? Вернуть его будет нельзя.",
                run: withdrawPunishment.bind(null, id),
              },
            ]}
          />
        </section>
      ) : null}
      {form ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
            Исправить и отправить снова
          </h2>
          {form}
        </section>
      ) : null}

      {requests.length ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
            Отработка и обжалование
          </h2>
          {requests.map((r) => {
            const canDecide =
              r.status === "pending" && (r.kind === "workoff" ? access.workoff : access.appeal);
            return (
              <article key={r.id} className="grid gap-3 rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-medium">
                    {PUNISHMENT_REQUEST_TITLE[r.kind as PunishmentRequestKind]}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {PUNISHMENT_REQUEST_STATUS_TITLE[r.status] ?? r.status}
                    {r.reviewerId ? ` · ${nameOf(r.reviewerId)}` : ""}
                  </span>
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    {formatMsk(r.createdAt)} МСК
                  </span>
                </div>
                <p className="m-0 text-[15px] whitespace-pre-line">{r.body}</p>
                <EvidenceView json={r.evidence} empty="Без доказательств." />
                {r.comment ? (
                  <p className="m-0 text-sm text-muted-foreground">Комментарий: {r.comment}</p>
                ) : null}
                {canDecide ? (
                  <CommentActions
                    actions={[
                      { label: "Принять", run: decidePunishmentRequest.bind(null, r.id, true) },
                      {
                        label: "Отклонить",
                        variant: "ems",
                        needsComment: true,
                        run: decidePunishmentRequest.bind(null, r.id, false),
                      },
                    ]}
                  />
                ) : r.status === "pending" && r.kind === "appeal" && access.author ? (
                  <p className="m-0 text-sm text-muted-foreground">
                    Обжалование вашего взыскания рассматривает другой HighStaff HAD или CD/DCD.
                  </p>
                ) : null}
              </article>
            );
          })}
        </section>
      ) : null}

      <section className="grid content-start gap-3">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">История</h2>
        <ol className="m-0 grid list-none gap-0 border-l p-0 pl-4">
          {events.map((e) => (
            <li key={e.id} className="relative grid gap-0.5 pb-4 last:pb-0">
              <span
                aria-hidden
                className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border bg-ink-900"
              />
              <span className="text-[15px]">
                {PUNISHMENT_ACTION_TITLE[e.action] ?? e.action}
                {e.actorId ? <span className="text-muted-foreground"> · {nameOf(e.actorId)}</span> : null}
              </span>
              <span className="font-mono text-xs text-muted-foreground">{formatMsk(e.at)} МСК</span>
              {e.comment ? (
                <span className="text-sm whitespace-pre-line text-muted-foreground">{e.comment}</span>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
