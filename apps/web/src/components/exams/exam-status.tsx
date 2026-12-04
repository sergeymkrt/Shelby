import { EXAM_KIND_TITLE, type ExamKind, examStatusTitle } from "@shelby/core/site";
import type { EmsExamRow } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import { formatMsk } from "@/lib/format";

const LOOK: Record<string, string> = {
  pending: "bg-info",
  scheduled: "bg-primary",
  passed: "bg-success",
  failed: "bg-ems-foreground",
  cancelled: "bg-ink-500",
};

export function ExamStatus({ e }: { e: Pick<EmsExamRow, "kind" | "status"> }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-xs font-medium whitespace-nowrap">
      <span aria-hidden className={cn("size-1.5 rounded-full", LOOK[e.status] ?? "bg-ink-500")} />
      {examStatusTitle(e.kind, e.status)}
    </span>
  );
}

/** «Экзамен PM» / «Лекция IN». */
export const examKindLabel = (e: Pick<EmsExamRow, "kind" | "department">) =>
  `${EXAM_KIND_TITLE[e.kind as ExamKind] ?? "Экзамен"} ${e.department}`;

/** Где и когда: «12.12.2026 18:00 МСК · 🔊 Экзамены» или состояние записи. */
export function examWhen(e: EmsExamRow): string {
  if (e.status === "scheduled" && e.scheduledAt)
    return `${formatMsk(e.scheduledAt)} МСК${e.channelName ? ` · 🔊 ${e.channelName}` : ""}`;
  if (e.status === "pending")
    return e.examinerName ? `Взял ${e.examinerName}, время не назначено` : "Ждёт экзаменатора";
  if (e.resultAt) return formatMsk(e.resultAt);
  return "—";
}

/** Строка списка: №, экзамен, сотрудник, экзаменатор, когда, статус; ведёт в карточку. */
export function ExamList({
  rows,
  showSubject = true,
  empty,
}: {
  rows: EmsExamRow[];
  showSubject?: boolean;
  empty: string;
}) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="m-0 grid list-none gap-0 divide-y rounded-lg border p-0">
      {rows.map((e) => (
        <li key={e.id}>
          <Link
            href={`/ems/exams/${e.id}`}
            className="grid gap-1 px-4 py-3 text-sm text-foreground no-underline hover:bg-accent"
          >
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-medium">
                №{e.id} · {examKindLabel(e)} · {e.examTitle}
              </span>
              <ExamStatus e={e} />
              <span className="ml-auto font-mono text-xs text-muted-foreground">{examWhen(e)}</span>
            </span>
            <span className="text-muted-foreground">
              {showSubject ? (
                <>
                  {e.subjectName}
                  {e.staticId ? <span className="font-mono"> · {e.staticId}</span> : null}
                  {e.subjectDepartment ? ` · ${e.subjectDepartment}` : ""}
                  {e.examinerName ? ` · экзаменатор ${e.examinerName}` : ""}
                </>
              ) : e.examinerName ? (
                `Экзаменатор: ${e.examinerName}`
              ) : (
                "Экзаменатор ещё не назначен"
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
