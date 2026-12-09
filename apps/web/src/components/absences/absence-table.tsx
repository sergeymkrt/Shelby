import {
  ABSENCE_KIND_TITLE,
  ABSENCE_PHASE_TITLE,
  type AbsenceKind,
  type AbsencePhase,
  absenceDays,
  absencePhase,
  daysText,
} from "@shelby/core/site";
import type { EmsAbsenceRow } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import { formatMsk } from "@/lib/format";

const LOOK: Record<AbsencePhase, string> = {
  pending: "bg-info",
  upcoming: "bg-primary",
  active: "bg-success",
  finished: "bg-ink-500",
  rejected: "bg-ems-foreground",
  cancelled: "bg-ink-500",
};

/** Статус отсутствия: на рассмотрении, одобрено, идёт сейчас, завершено, отклонено, отменено. */
export function AbsenceBadge({ a, now = new Date() }: { a: EmsAbsenceRow; now?: Date }) {
  const phase = absencePhase(a, now);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-xs font-medium whitespace-nowrap">
        <span aria-hidden className={cn("size-1.5 rounded-full", LOOK[phase])} />
        {ABSENCE_PHASE_TITLE[phase]}
      </span>
      {a.status === "approved" && a.pendingEndsAt ? (
        <span className="inline-flex h-6 items-center rounded-full border border-info px-2.5 text-xs text-info">
          Продление
        </span>
      ) : null}
    </span>
  );
}

export const absenceKind = (k: string) => ABSENCE_KIND_TITLE[k as AbsenceKind] ?? k;
export const absencePeriod = (a: { startsAt: Date; endsAt: Date }) =>
  `${formatMsk(a.startsAt)} — ${formatMsk(a.endsAt)}`;

/** Длительность отпуска в днях; у перерыва (минуты) — null. */
export const absenceLength = (a: { kind: string; startsAt: Date; endsAt: Date }) =>
  a.kind === "break" ? null : daysText(absenceDays(a));

/** Реестр отсутствий: сотрудник (Static · отдел · ранг), вид, период, статус. */
export function AbsenceTable({ rows, empty }: { rows: EmsAbsenceRow[]; empty: string }) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  const now = new Date();
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="phone-cards w-full border-collapse text-sm">
        <thead className="bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">№</th>
            <th className="px-3 py-2 font-medium">Сотрудник</th>
            <th className="px-3 py-2 font-medium">Вид</th>
            <th className="px-3 py-2 font-medium">Период, МСК</th>
            <th className="px-3 py-2 font-medium">Статус</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id} className="row-link border-t bg-card hover:bg-accent/40">
              <td className="px-3 py-2 font-mono">
                <Link
                  href={`/ems/work/absences/${a.id}`}
                  className="row-link-main text-amber-300 no-underline hover:underline"
                >
                  {a.id}
                </Link>
              </td>
              <td data-phone="title" className="px-3 py-2">
                <Link
                  href={`/ems/work/absences/${a.id}`}
                  className="text-foreground no-underline hover:underline"
                >
                  {a.subjectName}
                </Link>
                <span className="block font-mono text-xs text-muted-foreground">
                  {[
                    a.staticId,
                    a.department || null,
                    a.rank ? `${a.rank} ранг` : null,
                    a.highStaff ? "HighStaff" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </span>
              </td>
              <td className="px-3 py-2">{absenceKind(a.kind)}</td>
              <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                {absencePeriod(a)}
                {absenceLength(a) ? (
                  <span className="block text-muted-foreground">{absenceLength(a)}</span>
                ) : null}
              </td>
              <td className="px-3 py-2">
                <AbsenceBadge a={a} now={now} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
