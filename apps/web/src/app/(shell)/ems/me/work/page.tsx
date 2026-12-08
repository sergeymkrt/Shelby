import { canOpen, workRequestPhase } from "@shelby/core/site";
import { listEmsWorkReports, listEmsWorkRequests } from "@shelby/db/site";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { AnswerForm } from "@/components/work/answer-form";
import { BriefingForm } from "@/components/work/briefing-form";
import { WorkStatus, workTitle } from "@/components/work/work-card";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { workEmployees, workPeriod } from "@/lib/work";
import { answerWorkRequest } from "@/lib/work-actions";

export const metadata: Metadata = { title: "Брифинги и запросы работы" };

/**
 * В2 «Брифинги и запросы работы»: ответить на запрос проделанной работы (срок — из настроек; после
 * срока — с пометкой «Поздно»), подать отчёт после брифинга, свои отчёты и решения по ним.
 */
export default async function MyWorkPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/work");
  const me = viewer.discordId;
  if (!canOpen(viewer.access, page.audience) || !me)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const db = getDb();
  const [requests, reports, staff] = await Promise.all([
    listEmsWorkRequests(db, { subjectId: me, phase: "waiting" }),
    listEmsWorkReports(db, { authorId: me, limit: 50 }),
    viewer.actor?.employee ? workEmployees() : Promise.resolve([]),
  ]);
  const now = new Date();

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Моё" }, { label: page.title }]}
        title={page.title}
        lead="Отчёт после брифинга проверяет организатор или HighStaff HAD. На запрос проделанной работы ответьте до срока."
      />
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">
          Запросы проделанной работы
        </h2>
        {requests.length ? (
          requests.map((r) => {
            const overdue = workRequestPhase(r, now) === "overdue";
            return (
              <article key={r.id} className="grid gap-4 rounded-xl border bg-card p-5">
                <div className="grid gap-1">
                  <h3 className="m-0 font-display text-lg font-semibold">
                    Запрос №{r.id} от {r.initiatorName}
                  </h3>
                  <p className="m-0 text-sm">
                    Период: <span className="font-mono">{workPeriod(r)} МСК</span>
                  </p>
                  <p className={`m-0 text-sm ${overdue ? "text-ems-foreground" : "text-muted-foreground"}`}>
                    {overdue
                      ? `Срок ответа истёк ${formatMsk(r.dueAt)} МСК — ответ будет помечен «Поздно».`
                      : `Ответить до ${formatMsk(r.dueAt)} МСК.`}
                  </p>
                  {r.note ? <p className="m-0 text-[15px] whitespace-pre-line">{r.note}</p> : null}
                </div>
                <AnswerForm answer={answerWorkRequest.bind(null, r.id)} />
              </article>
            );
          })
        ) : (
          <p className="m-0 text-[15px]">Запросов нет.</p>
        )}
      </section>
      {viewer.actor?.employee ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Отчёт после брифинга</h2>
          <BriefingForm
            employees={staff
              .filter((e) => e.discordId !== me)
              .map(({ discordId, name, staticId, departments }) => ({
                discordId,
                name,
                staticId,
                departments,
              }))}
          />
        </section>
      ) : null}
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
                  <span className="text-muted-foreground">Комментарий: {r.decisionComment}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
