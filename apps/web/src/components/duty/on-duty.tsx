import { DUTY_HOSPITAL_TITLE, DUTY_HOSPITALS, DUTY_KIND_TITLE, type DutyKind } from "@shelby/core/site";
import type { EmsDutyRow } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";

const time = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

/** Кто сейчас дежурит — по больницам (виджет В1 и реестр Д9). */
export function OnDutyBoard({ duties, me }: { duties: EmsDutyRow[]; me: string | null }) {
  return (
    <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3">
      {DUTY_HOSPITALS.map((h) => {
        const list = duties.filter((d) => d.hospital === h);
        return (
          <li key={h} className="grid content-start gap-2 rounded-lg border bg-muted p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold">{DUTY_HOSPITAL_TITLE[h]}</span>
              <span className="font-mono text-xs text-muted-foreground">{list.length}</span>
            </div>
            {list.length ? (
              <ul className="m-0 grid list-none gap-1 p-0">
                {list.map((d) => (
                  <li key={d.id} className="flex items-baseline gap-2 text-sm">
                    <span className={cn("min-w-0 flex-1 truncate", d.userId === me && "text-amber-300")}>
                      {d.userName}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {DUTY_KIND_TITLE[d.kind as DutyKind] ?? d.kind} · с {time.format(d.startedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-sm text-muted-foreground">Никого</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
