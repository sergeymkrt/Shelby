import { canOpen, workRequestPhase } from "@shelby/core/site";
import { listEmsWorkReports, listEmsWorkRequests } from "@shelby/db/site";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { AnswerForm } from "@/components/work/answer-form";
import { WorkStatus, workTitle } from "@/components/work/work-card";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { workPeriod } from "@/lib/work";
import { answerWorkRequest } from "@/lib/work-actions";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Отчёты о работе" };

/**
 * В2 «Отчёты о работе»: отчёт после брифинга или по запросу HAD (срок задаёт инициатор; после срока —
 * с пометкой «Поздно»), свои отчёты и решения по ним. Без брифинга или запроса отчёт не подают (№84).
 */
export default async function MyWorkPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/work");
  const me = viewer.discordId;
  if (!canOpen(viewer.access, page.audience) || !me)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const db = getDb();
  const [requests, reports] = await Promise.all([
    listEmsWorkRequests(db, { subjectId: me, phase: "waiting" }),
    listEmsWorkReports(db, { authorId: me, limit: 50 }),
  ]);
  const now = new Date();

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Моя служба" }, { label: page.title }]}
        title={page.title}
        lead="Отчёт отправляют после брифинга или по запросу HAD — сдайте его до срока."
      />
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Нужно сдать</h2>
        {requests.length ? (
          requests.map((r) => {
            const overdue = workRequestPhase(r, now) === "overdue";
            return (
              <article key={r.id} className="grid gap-4 rounded-xl border bg-card p-5">
                <div className="grid gap-1">
                  <h3 className="m-0 font-display text-lg font-semibold">
                    {r.briefingId === null ? `Запрос №${r.id}` : `Отчёт после брифинга №${r.briefingId}`} от{" "}
                    {r.initiatorName}
                  </h3>
                  <p className="m-0 text-sm">
                    Период: <span className="font-mono">{workPeriod(r)} МСК</span>
                  </p>
                  <p className={`m-0 text-sm ${overdue ? "text-ems-foreground" : "text-muted-foreground"}`}>
                    {overdue
                      ? r.briefingId !== null
                        ? `Срок сдачи истёк ${formatMsk(r.dueAt)} МСК — отчёт после брифинга больше не принимается.`
                        : `Срок ответа истёк ${formatMsk(r.dueAt)} МСК — ответ будет помечен «Поздно».`
                      : `Ответить до ${formatMsk(r.dueAt)} МСК.`}
                  </p>
                  {r.note ? <RichText text={r.note} /> : null}
                </div>
                {now < r.periodTo ? (
                  <p className="m-0 text-sm text-muted-foreground">Сдать можно после конца периода.</p>
                ) : overdue && r.briefingId !== null ? null : (
                  <AnswerForm answer={answerWorkRequest.bind(null, r.id)} briefing={r.briefingId !== null} />
                )}
              </article>
            );
          })
        ) : (
          <p className="m-0 text-[15px]">Сдавать нечего.</p>
        )}
      </section>
      {reports.length ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Мои отчёты</h2>
          <ul className="m-0 grid list-none gap-0 divide-y rounded-lg border p-0">
            {reports.map((r) => (
              <li key={r.id} className="grid gap-1 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-medium">
                    №{r.id} · {workTitle(r.kind)}
                  </span>
                  <WorkStatus r={r} />
                  <span className="text-muted-foreground">
                    {r.kind === "request" ? "Инициатор" : "Организатор"}: {r.organizerName}
                  </span>
                  <span className="ml-auto font-mono text-xs text-muted-foreground">{workPeriod(r)}</span>
                </div>
                {r.decisionComment ? (
                  <span className="text-muted-foreground">
                    Комментарий: <RichLine text={r.decisionComment} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
