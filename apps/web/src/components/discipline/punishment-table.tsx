import {
  isPunishmentOverdue,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_STATUS_TITLE,
  type PunishmentKind,
  type PunishmentRules,
  type PunishmentStatus,
  stepLabel,
} from "@shelby/core/site";
import type { EmsPunishmentRow } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import { formatMsk, formatMskDay } from "@/lib/format";

const LOOK: Record<PunishmentStatus, string> = {
  pending: "bg-info",
  rejected: "bg-ems-foreground",
  withdrawn: "bg-ink-500",
  active: "bg-primary",
  worked_off: "bg-success",
  annulled: "bg-ink-500",
};

/** Статус взыскания: точка цвета и слово; просроченная отработка — отдельной пометкой. */
export function PunishmentBadge({ p, now = new Date() }: { p: EmsPunishmentRow; now?: Date }) {
  const status = p.status as PunishmentStatus;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-xs font-medium whitespace-nowrap">
        <span aria-hidden className={cn("size-1.5 rounded-full", LOOK[status] ?? "bg-ink-500")} />
        {PUNISHMENT_STATUS_TITLE[status] ?? p.status}
      </span>
      {isPunishmentOverdue(p, now) ? (
        <span className="inline-flex h-6 items-center rounded-full border border-ems-foreground px-2.5 text-xs text-ems-foreground">
          Просрочено
        </span>
      ) : null}
    </span>
  );
}

export const kindLine = (p: EmsPunishmentRow, rules: PunishmentRules) => {
  const step = stepLabel(p, rules);
  return `${PUNISHMENT_KIND_TITLE[p.kind as PunishmentKind] ?? p.kind}${step ? ` · ${step}` : ""}`;
};

/** Реестр взысканий: строка — ссылка на карточку. */
export function PunishmentTable({
  rows,
  rules,
  empty,
}: {
  rows: EmsPunishmentRow[];
  rules: PunishmentRules;
  empty: string;
}) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  const now = new Date();
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="phone-cards w-full border-collapse text-sm">
        <thead className="bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">№</th>
            <th className="px-3 py-2 font-medium">Сотрудник</th>
            <th className="px-3 py-2 font-medium">Отдел</th>
            <th className="px-3 py-2 font-medium">Вид</th>
            <th className="px-3 py-2 font-medium">Статья</th>
            <th className="px-3 py-2 font-medium">Статус</th>
            <th className="px-3 py-2 font-medium">Срок</th>
            <th className="px-3 py-2 font-medium">Создано</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="row-link border-t bg-card hover:bg-accent/40">
              <td className="px-3 py-2 font-mono">
                <Link
                  href={`/ems/work/discipline/${p.id}`}
                  className="row-link-main text-amber-300 no-underline hover:underline"
                >
                  {p.id}
                </Link>
              </td>
              <td data-phone="title" className="px-3 py-2">
                <Link
                  href={`/ems/work/discipline/${p.id}`}
                  className="text-foreground no-underline hover:underline"
                >
                  {p.subjectName}
                </Link>
                {p.staticId ? (
                  <span className="ml-1 font-mono text-xs text-muted-foreground">{p.staticId}</span>
                ) : null}
              </td>
              <td data-phone={p.department ? undefined : "hide"} className="px-3 py-2">
                {p.department || "—"}
              </td>
              <td className="px-3 py-2">{kindLine(p, rules)}</td>
              <td
                data-label="Статья"
                data-phone={p.articleNumber ? undefined : "hide"}
                className="px-3 py-2 font-mono"
              >
                {p.articleNumber || "—"}
              </td>
              <td className="px-3 py-2">
                <PunishmentBadge p={p} now={now} />
              </td>
              <td
                data-phone={p.status === "active" && p.dueAt ? undefined : "hide"}
                className="px-3 py-2 font-mono text-xs"
              >
                {p.status === "active" && p.dueAt ? `до ${formatMsk(p.dueAt)}` : "—"}
              </td>
              <td data-label="Создано" className="px-3 py-2 font-mono text-xs">
                {formatMskDay(p.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
