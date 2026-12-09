import { DUTY_HOSPITAL_TITLE, DUTY_HOSPITALS, DUTY_KIND_TITLE } from "@shelby/core/site";
import type { EmsDutyRow } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import { DutyStopButton } from "@/components/duty/duty-forms";
import { stopDuty } from "@/lib/duty-actions";

const time = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

/** Карточки: ПМП (без больницы) и каждая больница. */
const PLACES: { key: string; title: string; has: (d: EmsDutyRow) => boolean }[] = [
  { key: "fa", title: DUTY_KIND_TITLE.fa, has: (d) => d.kind === "fa" },
  ...DUTY_HOSPITALS.map((h) => ({
    key: h,
    title: DUTY_HOSPITAL_TITLE[h],
    has: (d: EmsDutyRow) => d.kind !== "fa" && d.hospital === h,
  })),
];

/**
 * Кто сейчас дежурит — ПМП и по больницам, только где кто-то есть (виджет В1 и реестр Д9). `stoppable` —
 * дежурства, с которых смотрящий может снять (№117).
 */
export function OnDutyBoard({
  duties,
  me,
  stoppable,
}: {
  duties: EmsDutyRow[];
  me: string | null;
  stoppable?: ReadonlySet<number>;
}) {
  if (!duties.length) return <p className="m-0 text-sm text-muted-foreground">Сейчас никто не дежурит.</p>;
  return (
    <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-4">
      {PLACES.map((p) => {
        const list = duties.filter(p.has);
        if (!list.length) return null;
        return (
          <li key={p.key} className="grid content-start gap-2 rounded-lg border bg-muted p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold">{p.title}</span>
              <span className="font-mono text-xs text-muted-foreground">{list.length}</span>
            </div>
            <ul className="m-0 grid list-none gap-1 p-0">
              {list.map((d) => (
                <li key={d.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                  <span className={cn("min-w-0 flex-1 truncate", d.userId === me && "text-amber-300")}>
                    {d.userName}
                  </span>
                  <span className="text-xs text-muted-foreground">с {time.format(d.startedAt)}</span>
                  {stoppable?.has(d.id) ? (
                    <DutyStopButton name={d.userName} submit={stopDuty.bind(null, d.id)} />
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
