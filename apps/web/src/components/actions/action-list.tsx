import {
  countActions,
  EMS_ACTION_KIND_TITLE,
  EMS_ACTION_KINDS,
  EMS_ACTION_RESULT_TITLE,
  type EmsActionKind,
  isEmsActionKind,
} from "@shelby/core/site";
import type { EmsActionRow } from "@shelby/db/site";
import Link from "next/link";
import { formatMsk } from "@/lib/format";

/** Сводка по видам: только засчитанные (без отменённых). */
export function ActionCounts({ rows }: { rows: readonly EmsActionRow[] }) {
  const counts = countActions(rows);
  const kinds = EMS_ACTION_KINDS.filter((k) => counts.get(k));
  if (!kinds.length) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
      {kinds.map((k) => (
        <li key={k} className="rounded-md border bg-muted px-3 py-1.5 text-sm">
          {EMS_ACTION_KIND_TITLE[k]}: <span className="font-semibold">{counts.get(k)}</span>
        </li>
      ))}
    </ul>
  );
}

const kindTitle = (k: string) => (isEmsActionKind(k) ? EMS_ACTION_KIND_TITLE[k as EmsActionKind] : k);

/** Журнал действий: что, когда, итог; отменённые — зачёркнуты, с причиной. */
export function ActionList({
  rows,
  empty,
  names,
}: {
  rows: readonly EmsActionRow[];
  empty: string;
  names?: ReadonlyMap<string, string>;
}) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="m-0 grid list-none gap-0 divide-y rounded-lg border p-0">
      {rows.map((r) => {
        const internal = r.link?.startsWith("/");
        const summary = r.link ? (
          internal ? (
            <Link href={r.link}>{r.summary}</Link>
          ) : (
            <a href={r.link} target="_blank" rel="noreferrer">
              {r.summary}
            </a>
          )
        ) : (
          r.summary
        );
        return (
          <li key={r.id} className="grid gap-0.5 px-4 py-3">
            <span className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
              <span className={r.cancelledAt ? "text-muted-foreground line-through" : "font-medium"}>
                {kindTitle(r.kind)}
              </span>
              <span className="text-muted-foreground">· {EMS_ACTION_RESULT_TITLE[r.result] ?? r.result}</span>
              {r.cancelledAt ? <span className="text-sm text-ems-foreground">не засчитано</span> : null}
            </span>
            <span className="text-sm">{summary}</span>
            <span className="font-mono text-xs text-muted-foreground">{formatMsk(r.at)} МСК</span>
            {r.cancelledAt ? (
              <span className="text-sm text-muted-foreground">
                Решение изменил {r.cancelledBy ? (names?.get(r.cancelledBy) ?? r.cancelledBy) : "старший"}
                {r.cancelReason ? `: ${r.cancelReason}` : ""}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
