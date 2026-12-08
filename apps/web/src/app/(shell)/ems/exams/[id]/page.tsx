import { toMskLocal } from "@shelby/core/site";
import { getEmsExam, getEmsMemberNames } from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { EvidenceView } from "@/components/discipline/evidence-view";
import {
  ExamCancelButton,
  ExamResultForm,
  ExamScheduleForm,
  ExamTakeButtons,
} from "@/components/exams/exam-actions";
import { ExamStatus, examKindLabel } from "@/components/exams/exam-status";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { cancelExam, resultExam, scheduleExam, takeExam } from "@/lib/exam-actions";
import { examAccess, examRights, voiceChannels, voiceUrl } from "@/lib/exams";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Экзамен", robots: { index: false, follow: false } };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px]">{children}</dd>
    </div>
  );
}

/**
 * Карточка экзамена или лекции — постоянная ссылка на результат (её вставляют в отчёт IN на повышение).
 * Открывает любой сотрудник EMS; экзаменатор здесь же берёт запись, назначает время и канал, ставит
 * результат; сотрудник или экзаменатор отменяет до результата.
 */
export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/exams/[id]");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const e = await getEmsExam(db, id);
  if (!e) notFound();
  const access = await examAccess(viewer, e);
  if (!access.view) return <Denied page={page} signedIn={viewer.access.signedIn} path={`/ems/exams/${id}`} />;
  const [voices, names] = await Promise.all([
    access.conduct ? voiceChannels() : Promise.resolve([]),
    getEmsMemberNames(db, e.cancelledBy ? [e.cancelledBy] : []),
  ]);
  // Список записей открыт только экзаменаторам.
  const conducts = (await examRights(viewer)).conduct.length > 0;
  const url = voiceUrl(e.channelId);
  const lecture = e.kind === "lecture";
  const me = viewer.discordId;
  const mine = !!me && e.examinerId === me;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          access.own
            ? lecture
              ? { label: "Мои лекции", href: "/ems/me/exams?kind=lecture" }
              : { label: "Мои экзамены", href: "/ems/me/exams" }
            : { label: "Экзамены", href: conducts ? "/ems/work/exams" : undefined },
          { label: `№${e.id}` },
        ]}
        title={`${examKindLabel(e)}: ${e.examTitle}`}
        lead={e.subjectName}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="grid content-start gap-5 rounded-xl border bg-card p-5">
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <Row label="Сотрудник">
              {e.subjectName}
              <span className="block font-mono text-xs text-muted-foreground">
                {[e.staticId, e.subjectDepartment || null, e.rank ? `${e.rank} ранг` : null]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </span>
            </Row>
            <Row label="Записался, МСК">
              <span className="font-mono text-sm">{formatMsk(e.createdAt)}</span>
            </Row>
            <Row label="Экзаменатор">{e.examinerName ?? "Ещё не назначен"}</Row>
            <Row label="Время, МСК">
              {e.scheduledAt ? (
                <span className="font-mono text-sm">{formatMsk(e.scheduledAt)}</span>
              ) : (
                "Не назначено"
              )}
            </Row>
            <Row label="Голосовой канал">
              {e.channelName ? (
                url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-amber-300 no-underline hover:underline"
                  >
                    🔊 {e.channelName}
                  </a>
                ) : (
                  `🔊 ${e.channelName}`
                )
              ) : (
                "—"
              )}
            </Row>
            {e.resultAt ? (
              <Row label={e.status === "cancelled" ? "Отменено, МСК" : "Результат, МСК"}>
                <span className="font-mono text-sm">{formatMsk(e.resultAt)}</span>
                {e.status === "cancelled" && e.cancelledBy ? (
                  <span className="block text-sm text-muted-foreground">
                    {names.get(e.cancelledBy) ?? e.cancelledBy}
                  </span>
                ) : null}
              </Row>
            ) : null}
          </dl>
          {e.note ? (
            <div className="grid gap-1.5">
              <h2 className="m-0 text-sm font-semibold">Комментарий при записи</h2>
              <p className="m-0 text-[15px] break-words whitespace-pre-line">{e.note}</p>
            </div>
          ) : null}
          {e.resultComment ? (
            <div className="grid gap-1.5">
              <h2 className="m-0 text-sm font-semibold">
                {e.status === "cancelled" ? "Причина отмены" : "Комментарий экзаменатора"}
              </h2>
              <p className="m-0 text-[15px] break-words whitespace-pre-line">{e.resultComment}</p>
            </div>
          ) : null}
          {e.evidence ? (
            <div className="grid gap-1.5">
              <h2 className="m-0 text-sm font-semibold">Доказательства</h2>
              <EvidenceView json={e.evidence} />
            </div>
          ) : null}
        </section>
        <aside className="grid content-start gap-4">
          <div className="grid gap-3 rounded-xl border bg-card p-5">
            <ExamStatus e={e} />
            {access.conduct || access.force ? (
              <ExamTakeButtons
                key={`${e.status}:${e.examinerId ?? ""}`}
                take={access.conduct && !e.examinerId ? takeExam.bind(null, e.id, false) : undefined}
                release={access.conduct && mine ? takeExam.bind(null, e.id, true) : undefined}
                force={access.force ? takeExam.bind(null, e.id, true) : undefined}
              />
            ) : null}
            {access.cancel ? <ExamCancelButton cancel={cancelExam.bind(null, e.id)} /> : null}
          </div>
          {access.conduct ? (
            <>
              <div className="grid gap-3 rounded-xl border bg-card p-5">
                <h2 className="m-0 text-sm font-semibold">
                  {e.scheduledAt ? "Перенести" : "Назначить время"}
                </h2>
                <ExamScheduleForm
                  key={e.scheduledAt?.getTime() ?? 0}
                  schedule={scheduleExam.bind(null, e.id)}
                  voices={voices}
                  initial={
                    e.scheduledAt && e.channelId
                      ? { scheduledAt: toMskLocal(e.scheduledAt), channelId: e.channelId }
                      : undefined
                  }
                />
              </div>
              <div className="grid gap-3 rounded-xl border bg-card p-5">
                <h2 className="m-0 text-sm font-semibold">Результат</h2>
                <ExamResultForm submit={resultExam.bind(null, e.id)} lecture={lecture} />
              </div>
            </>
          ) : null}
        </aside>
      </div>
    </>
  );
}
