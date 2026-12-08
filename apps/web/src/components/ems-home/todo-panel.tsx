import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import type { TodoGroup } from "@/lib/todo";

const SHOWN = 5;

/** «Ждёт вас» вверху главной EMS: дела группами, по пять в группе. Нет дел — блока нет. */
export function TodoPanel({
  groups,
  id = "todo",
  title = "Ждёт вас",
}: {
  groups: readonly TodoGroup[];
  id?: string;
  title?: string;
}) {
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  if (!total) return null;
  return (
    <section
      aria-labelledby={`${id}-h`}
      className="grid gap-4 rounded-xl border border-primary/40 bg-card p-4"
    >
      <h2 id={`${id}-h`} className="m-0 font-display text-lg font-semibold tracking-[-0.015em] text-primary">
        {title}: {total}
      </h2>
      <div className={cn("grid gap-x-6 gap-y-4", groups.length > 1 && "md:grid-cols-2")}>
        {groups.map((g) => (
          <div key={g.id} className="grid min-w-0 content-start gap-1">
            <h3 className="m-0 text-sm font-semibold text-muted-foreground">
              {g.title}
              {g.items.length > 1 ? ` · ${g.items.length}` : ""}
            </h3>
            <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] p-0">
              {g.items.slice(0, SHOWN).map((i) => (
                <li key={i.key}>
                  <Link
                    href={i.link}
                    className="-mx-2 grid gap-0.5 rounded-md px-2 py-2 text-foreground no-underline hover:bg-glow"
                  >
                    <span className="text-[15px] font-medium break-words">{i.title}</span>
                    {i.note ? (
                      <span
                        className={cn("text-sm", i.late ? "text-ems-foreground" : "text-muted-foreground")}
                      >
                        {i.note}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
            {g.items.length > SHOWN ? (
              <Link href={g.href} className="text-sm text-amber-300 no-underline hover:underline">
                Ещё {g.items.length - SHOWN}
              </Link>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
