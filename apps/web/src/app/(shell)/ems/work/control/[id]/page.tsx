import { workRequestPhase, WORK_REQUEST_PHASE_TITLE, workTypeText } from "@shelby/core/site";
import { getEmsMemberNames, getEmsWorkReport, getEmsWorkRequest } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { EvidenceView } from "@/components/discipline/evidence-view";
import { PageHead } from "@/components/shell/page-head";
import { WorkReviewActions } from "@/components/work/review-actions";
import { reviewProps, WorkStatus, workTitle } from "@/components/work/work-card";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { disciplineRights } from "@/lib/punishments";
import { getViewer } from "@/lib/viewer";
import { workPeriod, workReportAccess } from "@/lib/work";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Отчёт о работе", robots: { index: false, follow: false } };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px]">{children}</dd>
    </div>
  );
}

/**
 * Карточка отчёта Д6: сотрудник, организатор или инициатор, период, работа, доказательства, статус
 * и решение; проверка при праве. Отклонённый ответ на запрос — «Создать взыскание» (само не выдаётся).
 */
export default async function WorkReportPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/control/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const r = await getEmsWorkReport(db, id);
  if (!r) notFound();
  const access = await workReportAccess(viewer, r);
  if (!access.view || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={`/ems/work/control/${id}`} />;
  const [request, names, discipline] = await Promise.all([
    r.requestId ? getEmsWorkRequest(db, r.requestId) : null,
    getEmsMemberNames(
      db,
      [r.decidedBy].filter((x): x is string => !!x),
    ),
    disciplineRights(viewer),
  ]);
  const review = reviewProps(r, viewer.discordId, access);
  const punish = r.kind === "request" && r.status === "rejected" && discipline.create.length > 0;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          ...(r.authorId === viewer.discordId
            ? [{ label: "Моя служба" }, { label: "Отчёты о работе", href: "/ems/me/work" }]
            : [
                { label: "Проверка и управление" },
                { label: "Контроль работы", href: `/ems/work/control?kind=${r.kind}` },
              ]),
          { label: `№${r.id}` },
        ]}
        title={`${workTitle(r.kind)} №${r.id}`}
        lead={r.authorName}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="grid content-start gap-5 rounded-xl border bg-card p-5">
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <Row label="Сотрудник">
              {r.authorName}
              <span className="block font-mono text-xs text-muted-foreground">
                {[r.staticId, r.department || null, r.rank ? `${r.rank} ранг` : null]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </span>
            </Row>
            <Row label={r.kind === "request" ? "Инициатор запроса" : "Организатор брифинга"}>
              {r.organizerName}
            </Row>
            <Row label="Период, МСК">
              <span className="font-mono text-sm">{workPeriod(r)}</span>
            </Row>
            {r.workType ? <Row label="Вид работы">{workTypeText(r.workType)}</Row> : null}
            <Row label="Подан, МСК">
              <span className="font-mono text-sm">{formatMsk(r.createdAt)}</span>
            </Row>
            {request ? (
              <>
                <Row label="Запрос">
                  №{request.id} от {formatMsk(request.createdAt)}
                  {request.note ? (
                    <span className="block text-sm text-muted-foreground">
                      <RichLine text={request.note} />
                    </span>
                  ) : null}
                </Row>
                <Row label="Срок ответа, МСК">
                  <span className="font-mono text-sm">{formatMsk(request.dueAt)}</span>
                  <span className="block text-sm text-muted-foreground">
                    {r.late ? "Ответ после срока" : WORK_REQUEST_PHASE_TITLE[workRequestPhase(request)]}
                  </span>
                </Row>
              </>
            ) : null}
          </dl>
          <div className="grid gap-1.5">
            <h2 className="m-0 text-sm font-semibold">Выполненная работа</h2>
            <RichText text={r.work} />
          </div>
          <div className="grid gap-1.5">
            <h2 className="m-0 text-sm font-semibold">Доказательства</h2>
            <EvidenceView json={r.evidence} />
          </div>
        </section>
        <aside className="grid content-start gap-4">
          <div className="grid gap-3 rounded-xl border bg-card p-5">
            <WorkStatus r={r} />
            {r.decidedAt ? (
              <p className="m-0 text-sm text-muted-foreground">
                {r.status === "approved" ? "Принял" : "Отклонил"}{" "}
                {r.decidedBy ? (names.get(r.decidedBy) ?? r.decidedBy) : "—"}, {formatMsk(r.decidedAt)} МСК
              </p>
            ) : null}
            {r.decisionComment ? <RichText text={r.decisionComment} /> : null}
            {access.own && r.status === "pending" ? (
              <p className="m-0 text-sm text-muted-foreground">
                Это подали вы, решение принимает другой человек.
              </p>
            ) : null}
            {review ? <WorkReviewActions {...review} /> : null}
            {punish ? (
              <Link
                href={`/ems/work/discipline?tab=new&subject=${r.authorId}`}
                className="text-sm text-amber-300 no-underline hover:underline"
              >
                Создать взыскание
              </Link>
            ) : null}
          </div>
        </aside>
      </div>
    </>
  );
}
