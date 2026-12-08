import {
  ABSENCE_ACTION_TITLE,
  ABSENCE_SLOT_TITLE,
  ABSENCE_SLOTS,
  type AbsenceSlot,
  absencePhase,
  needsStagedApproval,
  toMskLocal,
} from "@shelby/core/site";
import {
  getEmsAbsence,
  getEmsMemberNames,
  listEmsAbsenceApprovals,
  listEmsAbsenceEvents,
} from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type * as React from "react";
import { AbsenceBadge, absenceKind, absenceLength } from "@/components/absences/absence-table";
import { AbsenceOwnActions } from "@/components/absences/own-actions";
import { Denied } from "@/components/denied";
import { type CommentAction, CommentActions } from "@/components/discipline/comment-actions";
import { EvidenceView } from "@/components/discipline/evidence-view";
import { PageHead } from "@/components/shell/page-head";
import {
  adminCancelAbsence,
  adminSetAbsenceEnd,
  decideAbsence,
  decideExtension,
  revokeAbsence,
} from "@/lib/absence-actions";
import { absenceAccess } from "@/lib/absences";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Отсутствие", robots: { index: false, follow: false } };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px]">{children}</dd>
    </div>
  );
}

/** Карточка отсутствия (Г5б): данные, скриншот, решение или согласования, продление, история. */
export default async function AbsencePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/absences/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const a = await getEmsAbsence(db, id);
  if (!a) notFound();
  const [approvals, events] = await Promise.all([
    listEmsAbsenceApprovals(db, [id]),
    listEmsAbsenceEvents(db, id),
  ]);
  const access = await absenceAccess(viewer, a, approvals);
  if (!access.view && !access.reject)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={`/ems/work/absences/${id}`} />;
  // Своё сотрудник ведёт в В8; техадминистратор правит и отменяет здесь (№88).
  if (access.own && !access.reject && !viewer.access.admin) redirect("/ems/me/absences");

  const names = await getEmsMemberNames(
    db,
    [a.decidedBy, ...approvals.map((x) => x.actorId), ...events.map((e) => e.actorId)].filter(
      (x): x is string => !!x,
    ),
  );
  const nameOf = (x: string | null) => (x ? (names.get(x) ?? x) : "—");
  const phase = absencePhase(a);
  const revoked = a.status === "cancelled" && events.some((e) => e.action === "revoke");
  const canRevoke = a.status === "approved" && a.kind !== "break" && phase !== "finished" && access.revoke;
  const staged = needsStagedApproval(a, a.kind);
  const given = new Map(approvals.map((x) => [x.slot as AbsenceSlot, x]));

  const decision: CommentAction[] = [];
  if (a.status === "pending" && access.decide)
    decision.push({
      label: staged && access.slot ? `Согласовать (${ABSENCE_SLOT_TITLE[access.slot]})` : "Одобрить",
      run: decideAbsence.bind(null, id, true),
    });
  const canReject =
    (a.status === "pending" || (a.kind === "break" && a.status === "approved")) && access.reject;
  if (canReject)
    decision.push({
      label: a.status === "approved" ? "Отклонить перерыв" : "Отклонить",
      variant: "ems",
      needsComment: true,
      confirm: a.status === "approved" ? "Отклонить уже начатый перерыв?" : undefined,
      run: decideAbsence.bind(null, id, false),
    });

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { label: "Проверка и управление" },
          { href: "/ems/work/absences", label: "Отпуска и перерывы" },
          { label: `№${a.id}` },
        ]}
        overline={`Отсутствие №${a.id}`}
        title={`${absenceKind(a.kind)} — ${a.subjectName}`}
        lead={
          <span className="flex flex-wrap items-center gap-2">
            <AbsenceBadge a={a} />
            <span className="font-mono text-xs">подано {formatMsk(a.createdAt)} МСК</span>
          </span>
        }
      />

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <dl className="m-0 grid gap-4 sm:grid-cols-4">
          <Row label="Сотрудник">
            {a.subjectName}
            {a.highStaff ? <span className="text-muted-foreground"> · HighStaff</span> : null}
          </Row>
          <Row label="Static ID">
            <span className="font-mono">{a.staticId ?? "—"}</span>
          </Row>
          <Row label="Отдел">{a.department || "Без отдела"}</Row>
          <Row label="Ранг">{a.rank ?? "—"}</Row>
          <Row label="Начало">
            <span className="font-mono">{formatMsk(a.startsAt)} МСК</span>
          </Row>
          <Row label="Окончание">
            <span className="font-mono">{formatMsk(a.endsAt)} МСК</span>
            {a.originalEndsAt ? (
              <span className="block font-mono text-xs text-muted-foreground">
                было {formatMsk(a.originalEndsAt)}
              </span>
            ) : null}
          </Row>
          {absenceLength(a) ? <Row label="Длительность">{absenceLength(a)}</Row> : null}
          {a.decidedBy ? (
            <Row label={revoked ? "Отменил" : a.status === "rejected" ? "Отклонил" : "Одобрил"}>
              {nameOf(a.decidedBy)}
              {a.decidedAt ? (
                <span className="block font-mono text-xs text-muted-foreground">
                  {formatMsk(a.decidedAt)} МСК
                </span>
              ) : null}
            </Row>
          ) : null}
        </dl>
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-5">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          {a.kind === "break" ? "Комментарий и доказательства" : "Причина"}
        </h2>
        {a.reason ? <RichText text={a.reason} /> : null}
        {a.kind === "break" ? <EvidenceView json={a.evidence} empty="Файлов нет." /> : null}
      </section>

      {a.decisionComment ? (
        <section className="grid gap-1 rounded-xl border border-primary/40 bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">Комментарий к решению</h2>
          <RichText text={a.decisionComment} />
        </section>
      ) : null}

      {staged ? (
        <section className="grid gap-3 rounded-xl border bg-card p-5">
          <h2 className="m-0 text-sm font-medium">Согласования отпуска HighStaff</h2>
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {ABSENCE_SLOTS.map((s) => {
              const g = given.get(s);
              return (
                <li key={s} className="grid gap-0.5 rounded-lg border bg-muted p-3">
                  <span className="text-xs text-muted-foreground">{ABSENCE_SLOT_TITLE[s]}</span>
                  <span className={g ? "text-success" : ""}>
                    {g
                      ? `✓ ${nameOf(g.actorId)}`
                      : a.status !== "pending" || (s === "curator" && !access.curatorNeeded)
                        ? "—"
                        : s === access.stage
                          ? "ждём"
                          : "после куратора"}
                  </span>
                  {g ? (
                    <span className="font-mono text-xs text-muted-foreground">{formatMsk(g.at)}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {decision.length ? (
        <section className="rounded-xl border bg-card p-5">
          <CommentActions title="Решение" placeholder="Почему отказ" actions={decision} />
        </section>
      ) : a.status === "pending" && access.stage ? (
        <p className="m-0 text-sm text-muted-foreground">Сейчас решает {ABSENCE_SLOT_TITLE[access.stage]}.</p>
      ) : null}

      {a.status === "approved" && a.pendingEndsAt && phase !== "finished" ? (
        <section className="grid gap-3 rounded-xl border bg-card p-5">
          <h2 className="m-0 text-sm font-medium">Запрошено продление до {formatMsk(a.pendingEndsAt)} МСК</h2>
          {access.reject ? (
            <CommentActions
              actions={[
                { label: "Продлить", run: decideExtension.bind(null, id, true) },
                {
                  label: "Отказать",
                  variant: "ems",
                  needsComment: true,
                  run: decideExtension.bind(null, id, false),
                },
              ]}
            />
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Ждёт решения рассматривающего.</p>
          )}
        </section>
      ) : null}

      {canRevoke ? (
        <section className="rounded-xl border bg-card p-5">
          <CommentActions
            title="Отменить отпуск"
            label="Комментарий с причиной"
            placeholder="Почему отпуск отменён — увидит сотрудник"
            actions={[
              {
                label: "Отменить отпуск",
                variant: "ems",
                needsComment: true,
                confirm: `Отменить отпуск — ${a.subjectName}?`,
                run: revokeAbsence.bind(null, id),
              },
            ]}
          />
        </section>
      ) : null}

      {viewer.access.admin && (a.status === "pending" || a.status === "approved") ? (
        <section className="grid gap-3 rounded-xl border bg-card p-5">
          <h2 className="m-0 text-sm font-medium">Изменить или отменить (техадминистратор)</h2>
          <AbsenceOwnActions
            cancel={adminCancelAbsence.bind(null, id)}
            extend={adminSetAbsenceEnd.bind(null, id)}
            extendFrom={toMskLocal(a.endsAt)}
            extendLabel="Изменить окончание"
          />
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
                {ABSENCE_ACTION_TITLE[e.action] ?? e.action}
                {e.actorId ? <span className="text-muted-foreground"> · {nameOf(e.actorId)}</span> : null}
              </span>
              <span className="font-mono text-xs text-muted-foreground">{formatMsk(e.at)} МСК</span>
              {e.comment ? (
                <span className="text-sm whitespace-pre-line text-muted-foreground">
                  {e.action === "slot" ? (
                    (ABSENCE_SLOT_TITLE[e.comment as AbsenceSlot] ?? e.comment)
                  ) : (
                    <RichLine text={e.comment} />
                  )}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
