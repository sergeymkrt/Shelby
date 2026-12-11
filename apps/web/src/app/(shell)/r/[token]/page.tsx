import { SUBMISSION_ACTION_TITLE, type SubmissionAction, type SubmissionStatus } from "@shelby/core/site";
import {
  getEmsForm,
  getEmsMemberNames,
  getEmsSubmission,
  getEmsSubmissionByToken,
  listEmsSubmissionEvents,
} from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { CircleCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type * as React from "react";
import { AnswersView } from "@/components/forms/answers-view";
import { EditDiff } from "@/components/forms/edit-diff";
import { FormFill } from "@/components/forms/form-fill";
import { StatusBadge } from "@/components/forms/status-badge";
import { SubmissionActions } from "@/components/forms/submission-actions";
import { LateBadge } from "@/components/reports/late-badge";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { answersOf, submissionAccess, submissionSchema } from "@/lib/forms";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ new?: string; edit?: string }>;
};

export const metadata: Metadata = { title: "Заявление", robots: { index: false, follow: false } };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px]">{children}</dd>
    </div>
  );
}

/**
 * Результат заявки по прямой ссылке (§8.3): любой без входа видит номер и статус, ответы — вошедшие сотрудники
 * EMS. Вошедший видит на том же адресе свои кнопки. Анонимная — без автора; ответы только проверяющим.
 * Внутреннее (кто проверял, комментарии к решению) — автору и тем, у кого есть права.
 */
export default async function SubmissionPage({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const db = getDb();
  const s = await getEmsSubmissionByToken(db, token);
  const form = s ? await getEmsForm(db, s.formId) : null;
  if (!s || !form) notFound();

  const viewer = await getViewer();
  const access = await submissionAccess(viewer, form, s);
  const { title, schema } = await submissionSchema(s);
  const status = s.status as SubmissionStatus;
  const events = await listEmsSubmissionEvents(db, s.id);
  const changed = events.some((e) => e.action === "override");
  const parent = s.parentId && access.internal ? await getEmsSubmission(db, s.parentId) : null;
  const names = access.internal
    ? await getEmsMemberNames(
        db,
        [s.reviewerId, ...events.map((e) => e.actorId)].filter((x): x is string => !!x),
      )
    : new Map<string, string>();
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? id) : "—");
  /** В анонимной заявке автора в истории не называем. */
  const actorOf = (id: string | null) =>
    !access.internal ? null : id === s.authorId && !access.author ? "заявитель" : nameOf(id);

  const cabinet = viewer.access.ems || viewer.access.admin;
  const editing = sp.edit === "1" && (access.edit || access.resubmit);

  return (
    <>
      <PageHead
        crumbs={
          access.isAuthor
            ? [
                { href: "/ems", label: "EMS" },
                cabinet
                  ? { href: "/ems/me/applications", label: "Мои заявления" }
                  : { href: "/ems/forms", label: "Заявления и услуги" },
                { label: `№${s.id}` },
              ]
            : access.internal
              ? [{ href: "/ems", label: "EMS" }, { label: `Заявление №${s.id}` }]
              : undefined
        }
        overline={`Заявление №${s.id}`}
        title={title}
        lead={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={status}
              changed={changed}
              label={form.staffKind === "hs_help" && status === "approved" ? "Отправлено" : undefined}
              meta={access.internal && status === "taken" ? nameOf(s.reviewerId) : null}
            />
            {s.late ? <LateBadge /> : null}
            <span className="font-mono text-xs">подано {formatMsk(s.createdAt)} МСК</span>
          </span>
        }
      />

      {sp.new === "1" && access.isAuthor ? (
        <section className="grid gap-3 rounded-xl border border-success/40 bg-card p-5" role="status">
          <p className="m-0 flex items-center gap-2 font-display text-lg font-semibold">
            <CircleCheckIcon className="size-5 text-success" />
            Заявление №{s.id} отправлено
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            {form.staffKind === "hs_help"
              ? "Спасибо! Руководство увидит ваш отчёт, решения ждать не нужно."
              : "Сохраните ссылку на эту страницу: по ней видно статус и решение. Когда решение примут, придёт уведомление на сайте и в личные сообщения Discord."}
          </p>
          <div className="flex flex-wrap gap-2">
            {cabinet ? (
              <Button asChild>
                <Link href="/ems/me/applications">Мои заявления</Link>
              </Button>
            ) : null}
            <Button asChild variant="secondary">
              <Link href="/ems">Вернуться в EMS</Link>
            </Button>
          </div>
        </section>
      ) : null}

      {editing ? (
        <FormFill
          formId={form.id}
          schema={schema}
          initial={answersOf(s.answers)}
          identity={{ name: s.authorName, staticId: s.staticId }}
          mode={{ kind: status === "revision" ? "resubmit" : "edit", token }}
        />
      ) : (
        <>
          <SubmissionActions
            token={token}
            access={access}
            retryHref={access.retry ? `/ems/forms/${form.slug}?retry=${token}` : null}
            decided={status === "approved" || status === "rejected" ? status : null}
          />

          {access.internal &&
          s.decisionComment &&
          (status === "rejected" || status === "revision" || status === "approved") ? (
            <section
              className={`grid gap-1 rounded-xl border bg-card p-5 ${status === "approved" ? "" : "border-primary/40"}`}
            >
              <h2 className="m-0 text-sm font-medium text-muted-foreground">
                {status === "revision" ? "Что доработать" : "Комментарий к решению"}
              </h2>
              <RichText text={s.decisionComment} />
            </section>
          ) : null}

          <section className="grid gap-4 rounded-xl border bg-card p-5">
            <dl className="m-0 grid gap-4 sm:grid-cols-3">
              {access.author ? (
                <>
                  <Row label="Заявитель">{s.authorName ?? "—"}</Row>
                  <Row label="Static ID">
                    <span className="font-mono">{s.staticId ?? "—"}</span>
                  </Row>
                </>
              ) : (
                <Row label="Заявитель">{form.anonymous ? "Анонимно" : "Скрыт"}</Row>
              )}
              {s.rankFrom !== null && s.rankTo !== null ? (
                <Row label="Ранг">
                  <span className="font-mono">
                    {s.rankFrom} → {s.rankTo}
                  </span>
                </Row>
              ) : s.rankFrom !== null ? (
                <Row label="Ранг при подаче">
                  <span className="font-mono">{s.rankFrom}</span>
                </Row>
              ) : null}
              {s.department && form.staffKind === "transfer" ? (
                <Row label="Перевод в отдел">{s.department}</Row>
              ) : null}
              {s.subjectName && access.answers ? <Row label="Помог">{s.subjectName}</Row> : null}
              {access.internal && s.reviewerId ? <Row label="Проверяющий">{nameOf(s.reviewerId)}</Row> : null}
              {parent ? (
                <Row label="Прошлая попытка">
                  <Link href={`/r/${parent.token}`} className="text-amber-300">
                    №{parent.id}
                  </Link>
                </Row>
              ) : null}
            </dl>
          </section>

          <section className="grid gap-4 rounded-xl border bg-card p-5">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Ответы</h2>
            {access.answers ? (
              <AnswersView schema={schema} answers={answersOf(s.answers)} />
            ) : (
              <p className="m-0 text-sm text-muted-foreground">
                {form.anonymous
                  ? "Анонимное заявление: ответы видят только проверяющие."
                  : form.staffKind === "hs_help"
                    ? "Ответы видят только автор и руководство."
                    : viewer.access.signedIn
                      ? "Ответы видят сотрудники EMS."
                      : "Ответы видят сотрудники EMS: войдите через Discord."}
              </p>
            )}
          </section>

          <section className="grid gap-3">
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
                    {actorOf(e.actorId) ? (
                      <span className="text-muted-foreground"> · {actorOf(e.actorId)}</span>
                    ) : null}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">{formatMsk(e.at)} МСК</span>
                  {access.internal ? (
                    <EditDiff events={events} id={e.id} schema={schema} current={answersOf(s.answers)} />
                  ) : null}
                  {access.internal && e.comment ? (
                    <RichText text={e.comment} className="text-sm text-muted-foreground" />
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </>
  );
}
