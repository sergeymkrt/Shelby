import {
  isTakeStale,
  WORK_REPORT_STATUS_TITLE,
  WORK_REPORT_TITLE,
  type WorkKind,
  richToPlain,
  workTypeText,
} from "@shelby/core/site";
import type { EmsWorkReportRow } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import { LateBadge } from "@/components/reports/late-badge";
import { formatMsk } from "@/lib/format";
import { decideWorkReport, takeWorkReport } from "@/lib/work-actions";
import { workPeriod } from "@/lib/work";
import { WorkReviewActions } from "./review-actions";
import { RichLine } from "@/components/content/rich-text";

const LOOK: Record<string, string> = {
  pending: "bg-info",
  approved: "bg-success",
  rejected: "bg-ems-foreground",
};

export function WorkStatus({ r }: { r: EmsWorkReportRow }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-xs font-medium whitespace-nowrap">
        <span aria-hidden className={cn("size-1.5 rounded-full", LOOK[r.status] ?? "bg-ink-500")} />
        {WORK_REPORT_STATUS_TITLE[r.status] ?? r.status}
      </span>
      {r.late ? <LateBadge /> : null}
    </span>
  );
}

export const workTitle = (kind: string) => WORK_REPORT_TITLE[kind as WorkKind] ?? "Отчёт";

/** Бронь: чья и до какого времени; null — нет живой брони. */
export function takenNote(r: EmsWorkReportRow, me: string, now = new Date()): string | null {
  if (!r.takenBy || !r.takenAt || isTakeStale(r.takenAt, now)) return null;
  const until = formatMsk(new Date(r.takenAt.getTime() + 30 * 60_000)).slice(11);
  return r.takenBy === me ? `Взято вами до ${until} МСК.` : `Взято другим проверяющим до ${until} МСК.`;
}

/** Решения для отчёта на проверке: принять/отклонить и бронь — с учётом чужой живой брони. */
export function reviewProps(r: EmsWorkReportRow, me: string, access: { decide: boolean; force: boolean }) {
  if (!access.decide || r.status !== "pending") return null;
  const note = takenNote(r, me);
  const mine = r.takenBy === me && !!note;
  const busy = !!note && !mine;
  return {
    approve: busy ? undefined : decideWorkReport.bind(null, r.id, true),
    reject: busy ? undefined : decideWorkReport.bind(null, r.id, false),
    take: note ? undefined : takeWorkReport.bind(null, r.id, false),
    release: mine || (busy && access.force) ? takeWorkReport.bind(null, r.id, true) : undefined,
    takenNote: note ?? undefined,
  };
}

/**
 * Карточка в сетке Д6: №, сотрудник, отдел, Static и дата, статус; организатор или инициатор, период,
 * работа; ссылка на доказательства; при праве — проверка прямо в карточке.
 */
export function WorkCard({
  r,
  me,
  access,
}: {
  r: EmsWorkReportRow;
  me: string;
  access: { decide: boolean; force: boolean };
}) {
  const review = reviewProps(r, me, access);
  return (
    <article className="row-link grid content-start gap-3 rounded-xl border bg-card p-4 hover:border-primary/50">
      <div className="flex items-baseline gap-2">
        <h3 className="m-0 min-w-0 truncate text-[15px] font-semibold">
          <Link
            href={`/ems/work/control/${r.id}`}
            className="row-link-main text-foreground no-underline hover:underline"
          >
            №{r.id} · {r.authorName}
          </Link>
        </h3>
        <span className="ml-auto font-mono text-xs text-muted-foreground">{r.department || "—"}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="font-mono">
          {[r.staticId ? `Static ${r.staticId}` : null, formatMsk(r.createdAt).slice(0, 10)]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <WorkStatus r={r} />
      </div>
      <dl className="m-0 grid gap-1 text-sm">
        <div>
          <dt className="inline font-medium">{r.kind === "request" ? "Инициатор: " : "Организатор: "}</dt>
          <dd className="inline">{r.organizerName}</dd>
        </div>
        <div>
          <dt className="inline font-medium">Период: </dt>
          <dd className="inline font-mono text-xs">{workPeriod(r)}</dd>
        </div>
        {r.workType ? (
          <div>
            <dt className="inline font-medium">Вид: </dt>
            <dd className="inline">{workTypeText(r.workType)}</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline font-medium">Работа: </dt>
          <dd className="inline line-clamp-3 break-words whitespace-pre-line">{richToPlain(r.work)}</dd>
        </div>
      </dl>
      <Link
        href={`/ems/work/control/${r.id}`}
        className="text-sm text-amber-300 no-underline hover:underline"
      >
        Открыть доказательства →
      </Link>
      {r.decisionComment ? (
        <p className="m-0 text-sm text-muted-foreground">
          Комментарий: <RichLine text={r.decisionComment} />
        </p>
      ) : null}
      {review ? <WorkReviewActions {...review} /> : null}
    </article>
  );
}
