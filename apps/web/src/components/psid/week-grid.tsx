import { minuteText, WEEKDAY_TITLE } from "@shelby/core/site";
import type { PsidOccurrence } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import { formatMskDay } from "@/lib/format";

export const occKey = (slotId: number, at: Date) => `${slotId}:${at.getTime()}`;

export type OccStatus = "done" | "missed" | "pending" | "upcoming";

export function occStatus(o: PsidOccurrence, results: ReadonlyMap<string, boolean>, now: Date): OccStatus {
  const r = results.get(occKey(o.slot.id, o.at));
  if (r === true) return "done";
  if (r === false) return "missed";
  return o.at <= now ? "pending" : "upcoming";
}

const STATUS: Record<OccStatus, { label: string; cls: string }> = {
  done: { label: "Проведена", cls: "text-success" },
  missed: { label: "Не проведена", cls: "text-ems-foreground" },
  pending: { label: "Ждёт отметки", cls: "text-amber-300" },
  upcoming: { label: "", cls: "" },
};

/** Неделя по дням: время, фракция, ответственный и отметка. Пустые дни — прочерк. */
export function PsidWeekGrid({
  weekStart,
  occurrences,
  results,
  now,
  me,
}: {
  weekStart: Date;
  occurrences: PsidOccurrence[];
  results: ReadonlyMap<string, boolean>;
  now: Date;
  me: string | null;
}) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(weekStart.getTime() + i * 24 * 3_600_000);
    const list = occurrences.filter((o) => o.slot.weekday === i + 1 && o.at >= weekStart);
    return { i, day, list };
  });
  const today = Math.floor((now.getTime() - weekStart.getTime()) / (24 * 3_600_000));
  return (
    <ol className="m-0 grid list-none gap-2 p-0 md:grid-cols-7">
      {days.map(({ i, day, list }) => (
        <li
          key={i}
          className={cn(
            "grid content-start gap-2 rounded-lg border bg-muted p-3",
            i === today && "border-primary/60",
          )}
        >
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-semibold">{WEEKDAY_TITLE[i + 1]}</span>
            <span className="font-mono text-xs text-muted-foreground">{formatMskDay(day).slice(0, 5)}</span>
          </div>
          {list.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {list.map((o) => {
                const s = occStatus(o, results, now);
                return (
                  <li
                    key={occKey(o.slot.id, o.at)}
                    className="grid gap-0.5 rounded-md bg-card px-2 py-1.5 text-sm"
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="font-mono">{minuteText(o.slot.minute)}</span>
                      <span className="font-semibold">{o.slot.faction}</span>
                    </span>
                    <span
                      className={cn(
                        "truncate text-xs",
                        o.slot.responsibleId === me ? "text-amber-300" : "text-muted-foreground",
                      )}
                    >
                      {o.slot.responsibleName}
                    </span>
                    {STATUS[s].label ? (
                      <span className={cn("text-xs", STATUS[s].cls)}>{STATUS[s].label}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </li>
      ))}
    </ol>
  );
}
