"use client";

import type { SiteViewer } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import { PinIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { sectionOf } from "@/lib/pages";
import { hubOf, navTree } from "./nav";
import { usePins } from "./pins";

/** Вкладки раздела («Карьера», «Моя служба»…) над страницей; страница без раздела — без вкладок. */
export function SectionTabs({ viewer }: { viewer: SiteViewer }) {
  const pathname = usePathname();
  const found = useMemo(
    () => hubOf(navTree(sectionOf(pathname, viewer), viewer), pathname),
    [pathname, viewer],
  );
  const { pins, toggle } = usePins();
  // На телефоне вкладки в одну прокручиваемую строку: открытая должна быть видна.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = nav.current;
    const el = box?.querySelector('[aria-current="page"]');
    if (box && el) box.scrollLeft += el.getBoundingClientRect().left - box.getBoundingClientRect().left;
  }, [found]);
  if (!found) return null;
  const { hub, active } = found;
  const tab = hub.tabs!.find((t) => t.href === active)!;
  const isPinned = pins.includes(active);
  return (
    <div className="flex items-start gap-2 border-b">
      <nav
        ref={nav}
        aria-label={hub.label}
        className="scrollbar-thin flex min-w-0 flex-1 gap-x-1 max-md:overflow-x-auto md:flex-wrap"
      >
        {hub.tabs!.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === active ? "page" : undefined}
            className="inline-flex min-h-11 shrink-0 items-center px-3 text-sm font-medium text-muted-foreground no-underline transition-colors duration-160 hover:text-foreground focus-visible:outline-offset-[-2px] aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-2px_0_var(--primary)] md:min-h-10"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <button
        type="button"
        onClick={() => toggle(active)}
        aria-pressed={isPinned}
        aria-label={isPinned ? `Открепить «${tab.label}»` : `Закрепить «${tab.label}» в меню`}
        title={isPinned ? "Открепить" : "Закрепить в меню"}
        className={cn(
          "grid size-11 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground md:size-10",
          isPinned && "text-primary",
        )}
      >
        <PinIcon className="size-4" strokeWidth={1.75} />
      </button>
    </div>
  );
}
