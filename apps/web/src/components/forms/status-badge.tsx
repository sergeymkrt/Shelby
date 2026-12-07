import { SUBMISSION_STATUS_TITLE, type SubmissionStatus } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";

/** StatusBadge (дизайн-система): точка цвета статуса и слово из @shelby/core — одни и те же везде. */
const LOOK: Record<SubmissionStatus | "draft", { dot: string; box: string }> = {
  draft: { dot: "bg-ink-500", box: "border-input bg-transparent" },
  pending: { dot: "bg-info", box: "bg-secondary" },
  taken: { dot: "bg-primary", box: "bg-secondary" },
  revision: { dot: "bg-primary", box: "border-input bg-transparent text-primary" },
  rejected: { dot: "bg-ems-foreground", box: "bg-secondary" },
  approved: { dot: "bg-success", box: "bg-secondary" },
  withdrawn: { dot: "bg-ink-500", box: "bg-secondary text-muted-foreground" },
};

export function StatusBadge({
  status,
  label,
  meta,
  changed,
}: {
  status: SubmissionStatus | "draft";
  /** Слово вместо названия статуса. */
  label?: string;
  /** Проверяющий или время — моно, приглушённо. */
  meta?: string | null;
  /** Решение изменено старшим. */
  changed?: boolean;
}) {
  const look = LOOK[status];
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full border border-transparent px-2.5 text-xs leading-none font-medium whitespace-nowrap text-foreground",
        look.box,
        changed && "border-input bg-transparent",
      )}
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", look.dot)} />
      {label ?? (status === "draft" ? "Черновик" : SUBMISSION_STATUS_TITLE[status])}
      {changed ? <span className="text-muted-foreground">· изменено</span> : null}
      {meta ? <span className="font-mono font-normal text-muted-foreground">{meta}</span> : null}
    </span>
  );
}
