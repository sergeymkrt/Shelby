import {
  evidenceItems,
  evidencePoints,
  isNormScope,
  promotionNormScope,
  rankNorm,
  promotionCommand,
  SUBMISSION_ACTION_TITLE,
  type SubmissionAction,
  type SubmissionStatus,
  tallyEvidence,
  minutesText,
  weeklyReportWeek,
} from "@shelby/core/site";
import {
  emsDutyMinutes,
  getEmsForm,
  getEmsMemberNames,
  getEmsSubmission,
  getEmsSubmissionRatingCounts,
  getEmsSubmissionRatings,
  listEmsRatingEvents,
  listEmsSubmissionEvents,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { AnswersView } from "@/components/forms/answers-view";
import { EditDiff } from "@/components/forms/edit-diff";
import { StatusBadge } from "@/components/forms/status-badge";
import { SubmissionActions } from "@/components/forms/submission-actions";
import { CopyCommand } from "@/components/reports/copy-command";
import { EvidenceAlbum } from "@/components/reports/evidence-album";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { readEnv } from "@/lib/env";
import { formatMsk, formatMskDay } from "@/lib/format";
import { normsAt } from "@/lib/norms";
import { actorOf, answersOf, submissionAccess, submissionSchema } from "@/lib/forms";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { nextReportId } from "@/lib/reports";
import type { SubmissionAccess } from "@/lib/forms";
import { LateBadge } from "@/components/reports/late-badge";
import { ActionCounts, ActionList } from "@/components/actions/action-list";
import { actionsOfWeek } from "@/lib/ems-actions";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Проверка отчёта", robots: { index: false, follow: false } };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px]">{children}</dd>
    </div>
  );
}

const NO_ACCESS: SubmissionAccess = {
  isAuthor: false,
  answers: false,
  author: false,
  internal: false,
  take: false,
  approve: false,
  reject: false,
  return: false,
  override: false,
  edit: false,
  withdraw: false,
  resubmit: false,
  takeover: false,
  release: false,
  rate: false,
  ownReview: false,
  retry: false,
};

const VERDICT = { up: "засчитано", down: "не засчитано" } as const;

/**
 * Д4 «Проверка отчёта»: шапка, альбом доказательств с 👍/👎 по одному файлу, решение и история. Одобрить
 * можно, когда оценено всё. После одобрения повышения — команда кадрового бота для копирования.
 */
export default async function ReportReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/reports/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const s = await getEmsSubmission(db, id);
  const form = s ? await getEmsForm(db, s.formId) : null;
  if (!s || !form || form.rightsObject !== "reports") notFound();
  const access = await submissionAccess(viewer, form, s);
  if (!access.internal)
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={`/ems/work/reports/${id}`}
        reason="Отчёт открыт тем, кто его проверяет: старшему составу и инструкторам отдела, HAD, отчёты IN — отделу DI."
      />
    );

  const { title, schema } = await submissionSchema(s);
  const answers = answersOf(s.answers);
  const status = s.status as SubmissionStatus;
  const [events, ratings, counts, ratingEvents, next] = await Promise.all([
    listEmsSubmissionEvents(db, s.id),
    getEmsSubmissionRatings(db, s.id),
    getEmsSubmissionRatingCounts(db, s.id),
    listEmsRatingEvents(db, s.id),
    nextReportId(viewer, s.id),
  ]);
  const items = evidenceItems(schema, answers);
  const tally = tallyEvidence(items, ratings, counts);
  const points = evidencePoints(schema, items, ratings, counts);
  // Норматив отчёта High Staff — по рангу и должности автора (№78).
  const scope = isNormScope(form.department)
    ? form.reportKind === "promotion"
      ? promotionNormScope(await actorOf(s.authorId), form.department, s.rankTo)
      : form.department
    : null;
  const norms = scope !== null ? await normsAt(scope, s.normsVersion) : null;
  const minPoints =
    norms === null
      ? null
      : form.reportKind === "weekly"
        ? norms.norms.weeklyMinPoints
        : s.rankTo !== null
          ? (rankNorm(norms.norms, s.rankTo)?.minPoints ?? null)
          : null;
  // Недельник: служебные действия автора за неделю отчёта (§9.6) — переносятся сами.
  const week = form.reportKind === "weekly" ? weeklyReportWeek(s.createdAt) : null;
  const [weekActions, weekDuty] = week
    ? await Promise.all([
        actionsOfWeek(s.authorId, week),
        emsDutyMinutes(db, s.authorId, { start: week.start, end: week.end }),
      ])
    : [null, null];
  const names = await getEmsMemberNames(
    db,
    [s.reviewerId, ...events.map((e) => e.actorId), ...ratingEvents.map((e) => e.actorId)].filter(
      (x): x is string => !!x,
    ),
  );
  const nameOf = (x: string | null) => (x ? (names.get(x) ?? x) : "—");
  const itemNo = new Map(items.map((it, n) => [it.id, n + 1]));
  const changed = events.some((e) => e.action === "override");
  const command =
    status === "approved" && form.reportKind === "promotion" && s.rankFrom !== null && s.rankTo !== null
      ? promotionCommand({
          discordId: s.authorId,
          from: s.rankFrom,
          to: s.rankTo,
          link: `${readEnv().authUrl.replace(/\/$/, "")}/r/${s.token}`,
        })
      : null;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { label: "Проверка и управление" },
          { href: "/ems/work/reports", label: "Отчёты" },
          { label: `№${s.id}` },
        ]}
        overline={`Отчёт №${s.id}`}
        title={title}
        lead={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={status}
              changed={changed}
              meta={status === "taken" ? nameOf(s.reviewerId) : null}
            />
            {s.late ? <LateBadge /> : null}
            <span className="font-mono text-xs">подано {formatMsk(s.createdAt)} МСК</span>
          </span>
        }
        actions={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href={`/r/${s.token}`} className="text-sm text-amber-300 no-underline hover:underline">
              Ссылка для автора
            </Link>
            {next ? (
              <Link
                href={`/ems/work/reports/${next}`}
                className="text-sm text-amber-300 no-underline hover:underline"
                title="Следующий отчёт в вашей очереди"
              >
                Следующий №{next} →
              </Link>
            ) : null}
          </span>
        }
      />

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <dl className="m-0 grid gap-4 sm:grid-cols-4">
          <Row label="Автор">{s.authorName ?? "—"}</Row>
          <Row label="Static ID">
            <span className="font-mono">{s.staticId ?? "—"}</span>
          </Row>
          <Row label="Отдел">{form.department || "HighStaff"}</Row>
          {s.rankFrom !== null && s.rankTo !== null ? (
            <Row label="Ранг">
              <span className="font-mono">
                {s.rankFrom} → {s.rankTo}
              </span>
            </Row>
          ) : (
            <Row label="Тип">{form.reportKind === "weekly" ? "Недельник" : "Отчёт"}</Row>
          )}
          {s.reviewerId ? <Row label="Проверяющий">{nameOf(s.reviewerId)}</Row> : null}
          {points.weighted || minPoints !== null ? (
            <Row label="Баллы">
              <span className="font-mono">{points.confirmed}</span>
              {tally.unrated ? (
                <span className="text-muted-foreground"> · до проверки {points.preliminary}</span>
              ) : null}
              {minPoints !== null ? (
                <span className={points.confirmed >= minPoints ? "text-success" : "text-ems-foreground"}>
                  {" "}
                  · норматив {minPoints}
                </span>
              ) : null}
              {norms?.version ? (
                <span className="text-xs text-muted-foreground"> (нормативы v{norms.version})</span>
              ) : null}
            </Row>
          ) : null}
          {items.length ? (
            <Row label="Доказательства">
              {tally.up} из {tally.total} засчитано
              {tally.actions !== tally.up ? (
                <span className="text-muted-foreground"> · действий {tally.actions}</span>
              ) : null}
              {tally.unrated ? (
                <span className="text-muted-foreground"> · {tally.unrated} без оценки</span>
              ) : null}
            </Row>
          ) : null}
        </dl>
      </section>

      {command ? <CopyCommand command={command} /> : null}

      {/* Взять — сверху: без брони оценивать нельзя. Решение — под доказательствами, после оценки. */}
      {access.take || access.takeover ? (
        <SubmissionActions
          token={s.token}
          access={{ ...NO_ACCESS, take: access.take, takeover: access.takeover }}
          retryHref={null}
          decided={null}
        />
      ) : null}

      {s.decisionComment && status !== "pending" && status !== "taken" ? (
        <section className="grid gap-1 rounded-xl border border-primary/40 bg-card p-5">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">
            {status === "revision" ? "Что доработать" : "Комментарий к решению"}
          </h2>
          <RichText text={s.decisionComment} />
        </section>
      ) : null}

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Доказательства</h2>
        <EvidenceAlbum
          token={s.token}
          items={items}
          submissionId={s.id}
          initial={Object.fromEntries(ratings)}
          initialCounts={Object.fromEntries(counts)}
          canRate={access.rate}
        />
      </section>

      <SubmissionActions
        token={s.token}
        access={{
          ...access,
          take: false,
          takeover: false,
          edit: false,
          withdraw: false,
          resubmit: false,
          retry: false,
        }}
        retryHref={null}
        decided={status === "approved" || status === "rejected" ? status : null}
        approveBlocked={
          access.approve && tally.unrated
            ? `Одобрить можно, когда оценены все доказательства: осталось ${tally.unrated}.`
            : null
        }
        id="decision"
        next={next ? { href: `/ems/work/reports/${next}`, label: `Следующий отчёт — №${next}` } : null}
      />

      {week && weekActions ? (
        <section className="grid gap-4 rounded-xl border bg-card p-5">
          <div className="grid gap-1">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
              Служебные действия автора
            </h2>
            <p className="m-0 text-sm text-muted-foreground">
              {formatMskDay(week.start)} — {formatMskDay(new Date(week.end.getTime() - 1))}: записаны сайтом
              автоматически, отменённые старшим не засчитываются.
            </p>
          </div>
          <p className="m-0 text-[15px]">
            <span className="text-muted-foreground">Дежурства за неделю: </span>
            <Link href="/ems/work/duty" className="font-mono text-foreground">
              {minutesText(weekDuty ?? 0)}
            </Link>
          </p>
          <ActionCounts rows={weekActions.rows} />
          <ActionList
            rows={weekActions.rows}
            names={weekActions.names}
            empty="За эту неделю сайт не записал служебных действий автора."
          />
        </section>
      ) : null}

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Ответы</h2>
        <AnswersView schema={schema} answers={answers} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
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
                  {SUBMISSION_ACTION_TITLE[e.action as SubmissionAction] ?? e.action}
                  <span className="text-muted-foreground"> · {nameOf(e.actorId)}</span>
                </span>
                <span className="font-mono text-xs text-muted-foreground">{formatMsk(e.at)} МСК</span>
                <EditDiff events={events} id={e.id} schema={schema} current={answers} />
                {e.comment ? <RichText text={e.comment} className="text-sm text-muted-foreground" /> : null}
              </li>
            ))}
          </ol>
        </section>
        {ratingEvents.length ? (
          <section className="grid content-start gap-3">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Оценки</h2>
            <ol className="m-0 grid list-none gap-2 p-0">
              {ratingEvents.map((e) => (
                <li key={e.id} className="grid gap-0.5 text-sm">
                  <span>
                    №{itemNo.get(e.item) ?? "?"}:{" "}
                    {e.previous ? `${VERDICT[e.previous as "up" | "down"]} → ` : ""}
                    <span className={e.verdict === "up" ? "text-success" : "text-ems-foreground"}>
                      {VERDICT[e.verdict as "up" | "down"]}
                      {e.count !== null ? ` (действий: ${e.count})` : ""}
                    </span>
                    <span className="text-muted-foreground"> · {nameOf(e.actorId)}</span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">{formatMsk(e.at)} МСК</span>
                  {e.reason ? (
                    <span className="text-muted-foreground">
                      <RichLine text={e.reason} />
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </>
  );
}
