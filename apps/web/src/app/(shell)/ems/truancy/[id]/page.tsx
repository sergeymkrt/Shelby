import {
  PUNISHMENT_STATUS_TITLE,
  type PunishmentStatus,
  parseTruancyPoints,
  parseVerdicts,
  TRUANCY_OUTCOME_TITLE,
  TRUANCY_PHASE_TITLE,
  type TruancyPhase,
  truancyPhase,
  truancyPlannedEnd,
  truancyTimeRange,
} from "@shelby/core/site";
import {
  getEmsMemberNames,
  getEmsTruancyCheck,
  listTruancyEvents,
  listTruancyPunishments,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type * as React from "react";
import { RichText } from "@/components/content/rich-text";
import { Denied } from "@/components/denied";
import { EvidenceView } from "@/components/discipline/evidence-view";
import { PageHead } from "@/components/shell/page-head";
import { liveValue } from "@/components/truancy/live-value";
import { DecisionForm, LiveCheck, PhaseBadge, PointList } from "@/components/truancy/truancy-forms";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { canDecideTruancy, truancyRights } from "@/lib/truancy";
import { cancelTruancy, decideTruancy, overrideTruancy, submitTruancy } from "@/lib/truancy-actions";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Проверка на прогулы" };

const LINK = "text-amber-300 no-underline hover:underline";
const h2 = "m-0 font-display text-lg font-semibold";

const ACTION_TITLE: Record<string, string> = {
  book: "Забронировал(а) маршрут",
  cancel: "Отменил(а) проверку",
  submit: "Отправил(а) отчёт",
  resubmit: "Отправил(а) исправленный отчёт",
  approve: "Одобрил(а)",
  reject: "Отклонил(а)",
  override: "Изменил(а) решение",
  route: "Маршрут изменён",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[13rem_1fr] sm:gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

/** Карточка проверки маршрута: данные, сверка, доказательства, решение, связанные выговоры, история. */
export default async function TruancyCheckPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/truancy/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const rights = await truancyRights(viewer);
  if (!viewer.discordId || !rights.view)
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={`/ems/truancy/${id}`}
        reason="Раздел открыт отделу HAD и руководству."
      />
    );
  const db = getDb();
  const c = await getEmsTruancyCheck(db, id);
  if (!c) notFound();
  const now = new Date();
  const phase = truancyPhase(c, now);
  const mine = c.authorId === viewer.discordId;
  const [events, punishments, decide, override] = await Promise.all([
    listTruancyEvents(db, id),
    listTruancyPunishments(db, id),
    c.status === "review" ? canDecideTruancy(viewer, c, "approve") : Promise.resolve(false),
    c.status === "approved" || c.status === "rejected"
      ? canDecideTruancy(viewer, c, "override_decision")
      : Promise.resolve(false),
  ]);
  const names = await getEmsMemberNames(db, [
    ...new Set([...events.map((e) => e.actorId), ...(c.reviewerId ? [c.reviewerId] : [])]),
  ]);
  const verdicts = parseVerdicts(c.verification);
  const ended = c.finishedAt ?? truancyPlannedEnd(c.startsAt);

  return (
    <>
      <PageHead
        crumbs={[
          { label: "EMS" },
          { href: "/ems/truancy", label: "Проверка на прогулы" },
          { label: `№${id}` },
        ]}
        title={`Проверка №${id}: маршрут №${c.routeNumber}`}
        lead={`${c.authorName} · ${formatMsk(c.startsAt)} МСК`}
      />

      <dl className="m-0 grid max-w-3xl gap-2 rounded-xl border bg-card p-5 text-sm">
        <Row label="Статус">
          <PhaseBadge phase={phase} />
        </Row>
        <Row label="Сотрудник">
          {c.authorName}
          {c.authorStatic ? <span className="text-muted-foreground"> · Static {c.authorStatic}</span> : null}
        </Row>
        <Row label="Маршрут">№{c.routeNumber}</Row>
        <Row label="Точки маршрута">
          <PointList points={parseTruancyPoints(c.points)} />
        </Row>
        <Row label="Начало (план)">
          <span className="font-mono">{formatMsk(c.startsAt)}</span> МСК
        </Row>
        <Row label={c.finishedAt ? "Фактическое окончание" : "Плановое окончание"}>
          <span className="font-mono">{formatMsk(ended)}</span> МСК
        </Row>
        {c.submittedAt ? (
          <Row label="Отчёт отправлен">
            <span className="font-mono">{formatMsk(c.submittedAt)}</span> МСК
          </Row>
        ) : null}
        {c.cancelledAt ? (
          <Row label="Отменена">
            <span className="font-mono">{formatMsk(c.cancelledAt)}</span> МСК
            {c.cancelledAt.getTime() >= c.startsAt.getTime()
              ? " · после начала, КД сохраняется"
              : " · до начала"}
          </Row>
        ) : null}
        {c.reviewerId ? (
          <Row label={c.status === "approved" ? "Одобрил(а)" : "Отклонил(а)"}>
            {names.get(c.reviewerId) ?? c.reviewerId}
            {c.decidedAt ? <span className="text-muted-foreground"> · {formatMsk(c.decidedAt)}</span> : null}
          </Row>
        ) : null}
        {c.rejectReason && c.status === "rejected" ? (
          <Row label="Причина отклонения">{c.rejectReason}</Row>
        ) : null}
        {c.comment ? (
          <Row label="Комментарий">
            <RichText text={c.comment} className="text-sm" />
          </Row>
        ) : null}
      </dl>

      {mine && (c.status === "booked" || c.status === "rejected") ? (
        <section className="grid max-w-3xl gap-3 rounded-xl border bg-card p-5">
          <LiveCheck
            check={liveValue(c)}
            cancel={cancelTruancy.bind(null, id)}
            submit={submitTruancy.bind(null, id)}
          />
        </section>
      ) : rights.revoke && c.status === "booked" ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className={h2}>Отменить чужую проверку</h2>
          <DecisionForm
            decide={cancelTruancy.bind(null, id)}
            approveLabel="Отменить проверку"
            allowReject={false}
          />
        </section>
      ) : null}

      {c.evidence ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className={h2}>Доказательства</h2>
          <EvidenceView json={c.evidence} />
        </section>
      ) : null}

      {c.evidence ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className={h2}>Выявленные прогульщики и сверка</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Сверка за время проверки: {truancyTimeRange(c.startsAt, ended)} МСК.
          </p>
          {verdicts.length ? (
            <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
              {verdicts.map((v) => (
                <li key={v.staticId} className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono">{v.staticId}</span>
                  <span>{v.name ?? "—"}</span>
                  <span className={v.outcome === "ok" ? "text-success" : "text-ems-foreground"}>
                    {v.outcome === "ok" ? "На выговор" : `Исключён: ${TRUANCY_OUTCOME_TITLE[v.outcome]}`}
                  </span>
                  {v.detail ? <span className="text-muted-foreground">{v.detail}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm">Не выявлены.</p>
          )}
        </section>
      ) : null}

      {decide ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className={h2}>Рассмотрение</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Одобрение — проекты «Строгий выговор» прошедшим сверку, от имени автора проверки; их одобряют во
            взысканиях. Отклонение — причина автору в личные сообщения.
          </p>
          <DecisionForm decide={decideTruancy.bind(null, id)} />
        </section>
      ) : null}

      {override ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className={h2}>Пересмотреть решение</h2>
          <p className="m-0 text-sm text-muted-foreground">
            {c.status === "approved"
              ? "Уже созданные проекты выговора остаются во взысканиях: отклоните или отзовите их там, если нужно."
              : "При одобрении проекты выговора создаются только тем, у кого их по этой проверке ещё нет."}
          </p>
          <DecisionForm
            decide={overrideTruancy.bind(null, id)}
            approveLabel="Изменить на «Одобрено»"
            rejectLabel="Изменить на «Отклонено»"
            allowApprove={c.status === "rejected"}
            allowReject={c.status === "approved"}
          />
        </section>
      ) : null}

      {punishments.length ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className={h2}>Заявки на выговор</h2>
          <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
            {punishments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline gap-x-3">
                <Link href={`/ems/work/discipline/${p.id}`} className={LINK}>
                  №{p.id}
                </Link>
                <span>{p.subjectName}</span>
                {p.staticId ? <span className="font-mono text-muted-foreground">{p.staticId}</span> : null}
                <span>{PUNISHMENT_STATUS_TITLE[p.status as PunishmentStatus] ?? p.status}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="grid max-w-3xl gap-3">
        <h2 className={h2}>История</h2>
        <ol className="m-0 grid list-none gap-2 p-0 text-sm">
          {events.map((e) => (
            <li key={e.id} className="grid gap-0.5 border-t pt-2 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-mono text-muted-foreground">{formatMsk(e.createdAt)}</span>
                <span>{names.get(e.actorId) ?? e.actorId}</span>
                <span>{ACTION_TITLE[e.action] ?? e.action}</span>
                {e.toStatus ? (
                  <span className="text-muted-foreground">
                    →{" "}
                    {e.toStatus === "booked"
                      ? "Забронировано"
                      : (TRUANCY_PHASE_TITLE[e.toStatus as TruancyPhase] ?? e.toStatus)}
                  </span>
                ) : null}
              </div>
              {e.comment ? <p className="m-0 text-muted-foreground">{e.comment}</p> : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
