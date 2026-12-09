import {
  BRIEFING_PHASE_TITLE,
  briefingPhase,
  isBriefingOverrun,
  PUNISHMENT_STATUS_TITLE,
  type PunishmentStatus,
  WORK_REQUEST_PHASE_TITLE,
  workRequestPhase,
} from "@shelby/core/site";
import { getEmsBriefing, listBriefingPunishments, listBriefingRequests } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefingDecision, BriefingRun } from "@/components/briefings/briefing-forms";
import { PHASE_TONE } from "@/components/briefings/phase";
import { RichText } from "@/components/content/rich-text";
import { Denied } from "@/components/denied";
import { EvidenceView } from "@/components/discipline/evidence-view";
import { PageHead } from "@/components/shell/page-head";
import { cancelBriefing, decideBriefing, finishBriefing, saveBriefingMedia } from "@/lib/briefing-actions";
import { briefingRights, canManageBriefing, canSeeBriefing, parseBriefingMedia } from "@/lib/briefings";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { workPeriod } from "@/lib/work";

export const metadata: Metadata = { title: "Брифинг" };

const LINK = "text-amber-300 no-underline hover:underline";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[12rem_1fr] sm:gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

/** №119 карточка брифинга: согласование, скриншоты, завершение, итоги — запросы отчётов и выговоры. */
export default async function BriefingPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/briefings/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const b = await getEmsBriefing(db, id);
  if (!b) notFound();
  if (!canSeeBriefing(viewer, b))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={`/ems/briefings/${id}`} />;
  const now = new Date();
  const phase = briefingPhase(b, now);
  const rights = briefingRights(viewer);
  const manage = canManageBriefing(viewer, b) && b.status === "scheduled";
  const decide = rights.supervisor && phase === "approval" && b.organizerId !== viewer.discordId;
  const [requests, punishments] =
    b.status === "ended"
      ? await Promise.all([listBriefingRequests(db, id), listBriefingPunishments(db, id)])
      : [[], []];
  const media = parseBriefingMedia(b.media);
  const shots = (files: string[]) => JSON.stringify({ files, links: [] });
  // В онлайне, не на брифинге и без взыскания — не из отделов брифинга, руководство или проводивший (№129).
  const spare = (() => {
    const present = new Set((b.present ?? "").split(" ").filter(Boolean));
    const absent = new Set((b.absent ?? "").split(" ").filter(Boolean));
    return (b.online ?? "")
      .split(" ")
      .filter((s) => s && !present.has(s) && !absent.has(s))
      .join(" ");
  })();

  return (
    <>
      <PageHead
        crumbs={[
          { label: "EMS" },
          { href: "/ems/briefings", label: "История брифингов" },
          { label: `№${id}` },
        ]}
        title={`Брифинг №${id}`}
        lead={`${b.departments.replace(/,/g, ", ")} · ${formatMsk(b.startsAt)} МСК`}
      />
      <dl className="m-0 grid max-w-3xl gap-2 rounded-xl border bg-card p-5 text-sm">
        <Row label="Состояние">
          <span className={PHASE_TONE[phase]}>{BRIEFING_PHASE_TITLE[phase]}</span>
          {phase === "running" && isBriefingOverrun(b, now) ? (
            <span className="text-ems-foreground"> · идёт дольше 40 минут</span>
          ) : null}
        </Row>
        <Row label="Проводит">{b.organizerName}</Row>
        <Row label="Отделы">{b.departments.replace(/,/g, ", ")}</Row>
        <Row label="Начало">
          <span className="font-mono">{formatMsk(b.startsAt)}</span> МСК
        </Row>
        <Row label="Место">{b.location}</Row>
        <Row label="Отчёт">{b.withReport ? "С отчётом" : "Без отчёта"}</Row>
        {b.endedAt ? (
          <Row label="Завершён">
            <span className="font-mono">{formatMsk(b.endedAt)}</span> МСК
          </Row>
        ) : null}
        {b.decisionComment ? <Row label="Комментарий к решению">{b.decisionComment}</Row> : null}
        {b.note ? (
          <Row label="Комментарий">
            <RichText text={b.note} className="text-sm" />
          </Row>
        ) : null}
      </dl>

      {decide ? (
        <section className="grid max-w-3xl gap-3">
          <h2 className="m-0 font-display text-lg font-semibold">Согласование</h2>
          <BriefingDecision
            approve={decideBriefing.bind(null, id, true)}
            reject={decideBriefing.bind(null, id, false)}
          />
        </section>
      ) : null}

      {manage ? (
        <BriefingRun
          media={media}
          running={phase === "running"}
          withReport={b.withReport}
          saveMedia={saveBriefingMedia.bind(null, id)}
          finish={finishBriefing.bind(null, id)}
          cancel={cancelBriefing.bind(null, id)}
        />
      ) : b.status === "ended" ? (
        <>
          <section className="grid max-w-3xl gap-3">
            <h2 className="m-0 font-display text-lg font-semibold">Итоги</h2>
            <dl className="m-0 grid gap-2 rounded-xl border bg-card p-5 text-sm">
              <Row label="На брифинге">
                <span className="font-mono">{b.present || "—"}</span>
              </Row>
              <Row label="В онлайне">
                <span className="font-mono">{b.online || "—"}</span>
              </Row>
              <Row label="Не пришли">
                <span className="font-mono">{b.absent || "—"}</span>
                {b.absent ? <span className="text-muted-foreground"> · проекты выговора</span> : null}
              </Row>
              {spare ? (
                <Row label="Без взыскания">
                  <span className="font-mono">{spare}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · в онлайне, но не из отделов брифинга, руководство или проводивший
                  </span>
                </Row>
              ) : null}
              {b.periodFrom && b.periodTo && b.dueAt ? (
                <Row label="Отчёт">
                  за{" "}
                  <span className="font-mono">
                    {workPeriod({ periodFrom: b.periodFrom, periodTo: b.periodTo })}
                  </span>
                  , сдать до <span className="font-mono">{formatMsk(b.dueAt)}</span> МСК
                </Row>
              ) : null}
            </dl>
          </section>
          <section className="grid gap-3 lg:grid-cols-2">
            <div className="grid content-start gap-2">
              <h3 className="m-0 text-sm font-medium">Планшет</h3>
              <EvidenceView json={shots(media.tablet)} empty="Скриншотов нет." />
            </div>
            <div className="grid content-start gap-2">
              <h3 className="m-0 text-sm font-medium">Строй</h3>
              <EvidenceView json={shots(media.formation)} empty="Скриншотов нет." />
            </div>
          </section>
          {requests.length ? (
            <section className="grid max-w-3xl gap-2">
              <h2 className="m-0 font-display text-lg font-semibold">Отчёты</h2>
              <ul className="m-0 grid list-none gap-1 p-0 text-sm">
                {requests.map((r) => (
                  <li key={r.id}>
                    {r.subjectName} <span className="font-mono text-muted-foreground">{r.staticId}</span> —{" "}
                    {r.reportId ? (
                      <Link href={`/ems/work/control/${r.reportId}`} className={LINK}>
                        отчёт №{r.reportId}
                      </Link>
                    ) : (
                      WORK_REQUEST_PHASE_TITLE[workRequestPhase(r, now)].toLowerCase()
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {punishments.length ? (
            <section className="grid max-w-3xl gap-2">
              <h2 className="m-0 font-display text-lg font-semibold">Выговоры за неявку</h2>
              <ul className="m-0 grid list-none gap-1 p-0 text-sm">
                {punishments.map((p) => (
                  <li key={p.id}>
                    <Link href={`/ems/work/discipline/${p.id}`} className={LINK}>
                      №{p.id}
                    </Link>{" "}
                    {p.subjectName} <span className="font-mono text-muted-foreground">{p.staticId}</span> —{" "}
                    <span className={cn(p.status === "pending" && "text-amber-300")}>
                      {PUNISHMENT_STATUS_TITLE[p.status as PunishmentStatus] ?? p.status}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </>
  );
}
