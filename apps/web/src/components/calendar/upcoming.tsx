import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import type { CalendarItem } from "@/lib/calendar";
import { formatMsk, formatMskDay, formatMskTime } from "@/lib/format";

const link = "text-amber-300 no-underline hover:underline";

/** Ближайшие события: дата и время МСК, название, видимость, «иду». */
export function UpcomingList({ items, empty }: { items: readonly CalendarItem[]; empty: string }) {
  if (!items.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
      {items.map((i) => (
        <li
          key={i.key}
          className={cn(
            "flex flex-wrap items-baseline gap-x-2",
            i.link && "row-link -mx-2 rounded-md px-2 py-0.5 hover:bg-accent/40",
          )}
        >
          <span className="font-mono text-muted-foreground">
            {formatMskDay(i.start).slice(0, 5)} {formatMskTime(i.start)}
          </span>
          {i.link ? (
            <Link href={i.link} className={cn("row-link-main", link)}>
              {i.title}
            </Link>
          ) : (
            <span>{i.title}</span>
          )}
          <span className="text-xs text-muted-foreground">{i.tag}</span>
          {i.going ? <span className="text-xs text-success">иду</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Мои сроки: до когда и что. */
export function DeadlineList({
  items,
  empty,
}: {
  items: readonly (CalendarItem & { due: Date })[];
  empty: string;
}) {
  if (!items.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
      {items.map((i) => (
        <li key={i.key} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-mono text-muted-foreground">до {formatMsk(i.due)}</span>
          {i.link ? (
            <Link href={i.link} className={link}>
              {i.title}
            </Link>
          ) : (
            <span>{i.title}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
