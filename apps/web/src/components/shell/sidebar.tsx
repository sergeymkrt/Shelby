"use client";

import { canOpen, type SiteViewer } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import { ChevronRightIcon, LinkIcon, PinIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { findPage, navLabel, sectionOf, type SiteSection } from "@/lib/pages";
import { flatItems, isActive, isGroup, navTree, type NavItem } from "./nav";
import { usePins } from "./pins";

const ALL_SECTIONS: SiteSection[] = ["general", "ems", "famq", "admin"];
const ADMIN: SiteViewer = { signedIn: true, ems: true, emsStaff: true, family: true, admin: true };

/** Иконки всех пунктов: закреплённый пункт показывается со своей иконкой из любого раздела. */
const ICONS = new Map(
  ALL_SECTIONS.flatMap((s) => flatItems(navTree(s, ADMIN))).flatMap((i) =>
    i.icon ? [[i.href, i.icon] as const] : [],
  ),
);

const itemClass =
  "relative flex min-h-11 md:min-h-9 items-center gap-2.5 rounded-md pr-2 pl-2.5 text-sm font-medium text-muted-foreground no-underline transition-colors duration-160 hover:bg-accent hover:text-foreground focus-visible:outline-offset-[-2px] [&>svg]:size-5 [&>svg]:shrink-0 aria-[current=page]:bg-secondary aria-[current=page]:text-foreground aria-[current=page]:[&>svg]:text-primary aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-2 aria-[current=page]:before:left-0 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-sm aria-[current=page]:before:bg-primary";

const labelClass =
  "px-2.5 pb-1 font-mono text-[11px] font-medium tracking-[0.12em] uppercase text-muted-foreground";

/**
 * Левая панель (design-system/components/Sidebar): контекст по разделу, группы, закрепление.
 * Пункты фильтруются по доступу; сервер всё равно проверяет каждую страницу.
 */
export function Sidebar({ viewer, onNavigate }: { viewer: SiteViewer; onNavigate?: () => void }) {
  const pathname = usePathname();
  const tree = useMemo(() => navTree(sectionOf(pathname), viewer), [pathname, viewer]);
  const items = flatItems(tree);
  const { pins, toggle } = usePins();

  // Активный — самый длинный подходящий адрес: «Кабинет» FAMQ, а не «О семье».
  const active = [...items, ...pins.map((href) => ({ href }))]
    .filter((i) => isActive(i.href, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const pinned: NavItem[] = pins.flatMap((href) => {
    const p = findPage(href);
    return p && canOpen(viewer, p.audience)
      ? [{ href, label: navLabel(p), icon: ICONS.get(href) ?? LinkIcon }]
      : [];
  });

  const row = (i: NavItem, sub = false) => {
    const isPinned = pins.includes(i.href);
    return (
      <li key={i.href} className="group/row relative list-none">
        <Link
          href={i.href}
          onClick={onNavigate}
          aria-current={active === i.href ? "page" : undefined}
          className={cn(itemClass, "pr-9", sub && "min-h-11 font-normal md:min-h-[34px]")}
        >
          {i.icon && !sub ? <i.icon strokeWidth={1.75} /> : null}
          <span className="min-w-0 flex-1 truncate">{i.label}</span>
        </Link>
        <button
          type="button"
          onClick={() => toggle(i.href)}
          aria-pressed={isPinned}
          aria-label={isPinned ? `Открепить «${i.label}»` : `Закрепить «${i.label}»`}
          title={isPinned ? "Открепить" : "Закрепить"}
          className={cn(
            "absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-sm text-muted-foreground transition-opacity duration-160 hover:bg-ink-700 hover:text-foreground",
            "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-60",
            isPinned && "text-primary opacity-100 pointer-coarse:opacity-100",
          )}
        >
          <PinIcon className="size-3.5" strokeWidth={1.75} />
        </button>
      </li>
    );
  };

  return (
    <nav aria-label="Разделы" className="flex min-h-0 flex-1 flex-col gap-4">
      <p className="overline px-2 text-[11px] text-primary">{tree.context}</p>

      {pinned.length > 0 ? (
        <div className="grid gap-0.5">
          <p className={labelClass}>Закреплённое</p>
          <ul className="m-0 grid gap-0.5 p-0">{pinned.map((i) => row(i))}</ul>
        </div>
      ) : null}

      {tree.sections.map((s, si) => (
        <div key={s.label ?? si} className="grid gap-0.5">
          {s.label ? <p className={labelClass}>{s.label}</p> : null}
          <ul className="m-0 grid gap-0.5 p-0">
            {s.items.map((x) =>
              isGroup(x) ? (
                <li key={x.label} className="list-none">
                  <details
                    className="group/g"
                    // Группа с активной страницей открыта; дальше человек раскрывает сам.
                    open={x.items.some((i) => i.href === active) || undefined}
                  >
                    <summary
                      className={cn(itemClass, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}
                    >
                      <x.icon strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate">{x.label}</span>
                      <ChevronRightIcon
                        className="size-4! text-muted-foreground transition-transform duration-160 group-open/g:rotate-90"
                        strokeWidth={1.75}
                      />
                    </summary>
                    <ul className="m-0 mt-0.5 mb-1 ml-[19px] grid gap-0.5 border-l py-0 pr-0 pl-2">
                      {x.items.map((i) => row(i, true))}
                    </ul>
                  </details>
                </li>
              ) : (
                row(x)
              ),
            )}
          </ul>
        </div>
      ))}
    </nav>
  );
}
