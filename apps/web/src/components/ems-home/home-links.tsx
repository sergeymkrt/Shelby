import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { HomeLink } from "@/lib/home";

/** Первые ссылки блока плитками; остальное — на страницах «Все инструменты». */
export function HomeLinks({ links }: { links: HomeLink[] }) {
  return (
    <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3">
      {links.map((l) => (
        <li key={l.href + l.label}>
          <Link
            href={l.href}
            className="group flex h-full items-center gap-3 rounded-lg border bg-muted px-4 py-3 text-foreground no-underline hover:border-primary/50"
          >
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-[15px] font-semibold">{l.label}</span>
              {l.hint ? <span className="truncate text-sm text-muted-foreground">{l.hint}</span> : null}
            </span>
            <ArrowRightIcon
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground group-hover:text-primary"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
