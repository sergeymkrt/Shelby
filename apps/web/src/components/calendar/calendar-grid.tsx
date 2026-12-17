import { type CalendarKind, type CalendarView, mskDateKey } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import { formatMskDay, formatMskTime } from "@/lib/format";
import type { CalendarItem } from "@/lib/calendar";

const DAY_MS = 24 * 3_600_000;
const WEEKDAYS = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"];

/** Цвет полосы слева — вид записи. */
export const KIND_BAR: Record<CalendarKind, string> = {
  event: "border-l-primary",
  weekly: "border-l-info",
  psid: "border-l-chart-2",
  absence: "border-l-bone-400",
  punishment: "border-l-ems",
  exam: "border-l-success",
  work: "border-l-chart-4",
  promotion: "border-l-amber-300",
  game: "border-l-chart-3",
};

/** Попадает ли запись в сутки: промежуток пересекает их, срок — внутри. */
export const onDay = (i: CalendarItem, day: Date) => {
  const end = day.getTime() + DAY_MS;
  if (i.deadline) return i.start.getTime() >= day.getTime() && i.start.getTime() < end;
  return i.start.getTime() < end && i.end.getTime() > day.getTime();
};

/** Время записи в этих сутках: «18:00», «до 23:59», «весь день». */
export function timeIn(i: CalendarItem, day: Date): string {
  if (i.deadline) return `до ${formatMskTime(i.start)}`;
  const startsHere = i.start.getTime() >= day.getTime();
  const endsHere = i.end.getTime() <= day.getTime() + DAY_MS;
  if (startsHere) return formatMskTime(i.start);
  if (endsHere && i.end.getTime() < day.getTime() + DAY_MS) return `до ${formatMskTime(i.end)}`;
  return "весь день";
}

function Entry({ i, day, compact }: { i: CalendarItem; day: Date; compact?: boolean }) {
  const time = timeIn(i, day);
  // В клетке месяца узко: название — первой строкой, время — под ним («весь день» там не пишем),
  // иначе от «Недельника» остаётся «Н.».
  const body = compact ? (
    <>
      <span className="min-w-0 truncate">{i.title}</span>
      {time !== "весь день" ? (
        <span className="truncate font-mono text-[11px] leading-tight text-muted-foreground">{time}</span>
      ) : null}
    </>
  ) : (
    <>
      <span className="shrink-0 font-mono text-xs text-muted-foreground">{time}</span>
      <span className="min-w-0">{i.title}</span>
      <span className="text-xs text-muted-foreground">{i.tag}</span>
      {i.status === "pending" ? <span className="text-xs text-info">на согласовании</span> : null}
      {i.status === "rejected" ? <span className="text-xs text-ems-foreground">не согласовано</span> : null}
      {i.going ? <span className="text-xs text-success">иду</span> : null}
    </>
  );
  const cls = cn(
    "flex min-w-0 rounded-sm border-l-2 bg-card px-1.5 py-0.5 text-[13px] text-foreground no-underline",
    KIND_BAR[i.kind],
    compact ? "flex-col" : "flex-wrap items-baseline gap-1.5 py-1.5 text-sm",
    i.status === "rejected" || i.status === "pending" ? "opacity-70" : "",
  );
  return i.link ? (
    <Link href={i.link} className={cn(cls, "hover:bg-glow")} title={`${i.title} · ${time} · ${i.tag}`}>
      {body}
    </Link>
  ) : (
    <span className={cls} title={`${i.title} · ${time} · ${i.tag}`}>
      {body}
    </span>
  );
}

/**
 * Сетка календаря: месяц — недели по 7 дней (до 3 записей в клетке, остальное — по ссылке на день),
 * неделя — 7 колонок, день — список. Все даты — МСК.
 */
export function CalendarGrid({
  view,
  days,
  items,
  now,
  month,
  dayHref,
}: {
  view: CalendarView;
  days: Date[];
  items: CalendarItem[];
  now: Date;
  /** Месяц якоря «ГГГГ-ММ» — дни других месяцев приглушены. */
  month: string;
  dayHref: (key: string) => string;
}) {
  const today = mskDateKey(now);
  if (view === "day") {
    const day = days[0]!;
    const list = items.filter((i) => onDay(i, day));
    return list.length ? (
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {list.map((i) => (
          <li key={i.key}>
            <Entry i={i} day={day} />
          </li>
        ))}
      </ul>
    ) : (
      <p className="m-0 rounded-lg border bg-muted p-4 text-sm text-muted-foreground">
        В этот день событий нет.
      </p>
    );
  }

  // На телефоне дни идут списком: прошедшие свёрнуты, чтобы он начинался с сегодняшнего.
  const keys = days.map((d) => mskDateKey(d));
  const past = (key: string) => keys.includes(today) && key < today;
  const foldable = days.some((d, n) => past(keys[n]!) && (view === "week" || items.some((i) => onDay(i, d))));

  return (
    <div className="group/cal grid gap-1.5">
      {foldable ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground md:hidden">
          <input type="checkbox" className="accent-primary" />
          Показать прошедшие дни
        </label>
      ) : null}
      <ol className="m-0 hidden list-none grid-cols-7 gap-1.5 p-0 md:grid" aria-hidden>
        {WEEKDAYS.map((w) => (
          <li key={w} className="px-2 font-mono text-xs text-muted-foreground">
            {w}
          </li>
        ))}
      </ol>
      <ol className="m-0 grid list-none gap-1.5 p-0 md:grid-cols-7">
        {days.map((day, n) => {
          const key = mskDateKey(day);
          const list = items.filter((i) => onDay(i, day));
          const shown = view === "month" ? list.slice(0, 3) : list;
          const other = view === "month" && !key.startsWith(month);
          return (
            <li
              key={key}
              className={cn(
                "grid min-w-0 md:min-h-24 grid-cols-[minmax(0,1fr)] content-start gap-1 rounded-lg border bg-muted p-1.5",
                key === today && "border-primary/60",
                other && "opacity-50",
                view === "month" && !list.length && key !== today
                  ? "max-md:hidden"
                  : past(key) && "max-md:hidden max-md:group-has-[input:checked]/cal:grid",
              )}
            >
              <Link
                href={dayHref(key)}
                className="flex items-baseline justify-between gap-2 px-0.5 text-sm text-foreground no-underline hover:text-amber-300"
              >
                <span className="font-semibold md:hidden">{WEEKDAYS[n % 7]}</span>
                <span
                  className={cn(
                    "font-mono text-xs",
                    key === today ? "text-amber-300" : "text-muted-foreground",
                  )}
                >
                  {formatMskDay(day).slice(0, 5)}
                </span>
              </Link>
              {!list.length && key === today ? (
                <span className="px-0.5 text-sm text-muted-foreground md:hidden">Сегодня событий нет</span>
              ) : null}
              {shown.map((i) => (
                <Entry key={i.key} i={i} day={day} compact />
              ))}
              {list.length > shown.length ? (
                <Link
                  href={dayHref(key)}
                  className="px-0.5 text-xs text-muted-foreground no-underline hover:text-foreground"
                >
                  ещё {list.length - shown.length}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
