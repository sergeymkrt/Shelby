"use client";

import { canOpen, type SiteViewer } from "@shelby/core/site";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@shelby/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@shelby/ui/tooltip";
import { cn } from "@shelby/ui/utils";
import { ChevronRightIcon, LinkIcon, PinIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type * as React from "react";
import { useEffect, useId, useMemo, useRef } from "react";
import { findPage, navLabel, sectionOf, type SiteSection } from "@/lib/pages";
import { flatItems, isActive, isGroup, type NavGroup, navPath, navTree, type NavItem } from "./nav";
import { usePins } from "./pins";
import { useSidebar } from "./sidebar-state";

const ALL_SECTIONS: SiteSection[] = ["general", "ems", "famq", "admin"];
const ADMIN: SiteViewer = {
  signedIn: true,
  ems: true,
  emsStaff: true,
  emsHad: true,
  family: true,
  adminTools: [],
  admin: true,
};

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

/** Пункт полосы иконок: квадрат по центру, подпись — во всплывающей подсказке. */
const stripClass = "size-10 justify-center self-center px-0 md:min-h-10";

/** Значок пункта без своей иконки в полосе — первая буква названия. */
function Letter({ label }: { label: string }) {
  return (
    <span aria-hidden className="grid size-5 place-items-center font-display text-sm font-semibold">
      {label.slice(0, 1)}
    </span>
  );
}

/**
 * Группа панели с кнопкой-заголовком. Свёрнутая показывает только `current` — строку открытой страницы,
 * чтобы было видно, где находишься.
 */
function Fold({
  open,
  onToggle,
  head,
  headClass,
  listClass,
  current,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  head: React.ReactNode;
  headClass: string;
  listClass: string;
  current: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className={cn("w-full cursor-pointer border-0 bg-transparent text-left", headClass)}
      >
        {head}
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-4! shrink-0 text-muted-foreground transition-transform duration-160 motion-reduce:transition-none",
            open && "rotate-90",
          )}
          strokeWidth={1.75}
        />
      </button>
      <ul id={id} hidden={!open && !current} className={cn(listClass, !open && !current && "hidden")}>
        {open ? children : current}
      </ul>
    </>
  );
}

/**
 * Левая панель (design-system/components/Sidebar): контекст по разделу, группы, закрепление.
 * Пункты фильтруются по доступу; сервер всё равно проверяет каждую страницу.
 * `collapsible` — панель AppShell на компьютере: сворачивается в полосу иконок, группы открываются меню
 * справа. В меню телефона панель всегда развёрнута.
 */
export function Sidebar({
  viewer,
  onNavigate,
  collapsible = false,
}: {
  viewer: SiteViewer;
  onNavigate?: () => void;
  collapsible?: boolean;
}) {
  const { collapsed: strip, groups, setGroup } = useSidebar();
  const collapsed = collapsible && strip;
  const pathname = usePathname();
  const tree = useMemo(() => navTree(sectionOf(pathname, viewer), viewer), [pathname, viewer]);
  const items = flatItems(tree);
  const { pins, toggle } = usePins();

  // Активный — самый длинный подходящий адрес: «Кабинет» FAMQ, а не «О семье».
  const active = [...items, ...pins.map((href) => ({ href }))]
    .filter((i) => isActive(i.href, navPath(pathname)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  // Открытый пункт ниже края панели — прокрутить к нему саму панель, страницу не трогая.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = nav.current?.querySelector('[aria-current="page"]');
    const box = nav.current?.parentElement;
    if (!el || !box) return;
    const e = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (e.top < b.top || e.bottom > b.bottom) box.scrollTop += e.top - b.top - (b.height - e.height) / 2;
  }, [active, collapsed]);

  const pinned: NavItem[] = pins.flatMap((href) => {
    const p = findPage(href);
    return p && canOpen(viewer, p.audience) && !viewer.closed?.includes(href)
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

  if (collapsed) {
    const tip = (label: string, trigger: React.ReactElement) => (
      <Tooltip>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
    const iconRow = (i: NavItem) => (
      <li key={i.href} className="grid list-none">
        {tip(
          i.label,
          <Link
            href={i.href}
            aria-label={i.label}
            aria-current={active === i.href ? "page" : undefined}
            className={cn(itemClass, stripClass)}
          >
            {i.icon ? <i.icon strokeWidth={1.75} /> : <Letter label={i.label} />}
          </Link>,
        )}
      </li>
    );
    const blocks = [
      ...(pinned.length ? [{ key: "pins", items: pinned as (NavItem | NavGroup)[] }] : []),
      ...tree.sections.map((sec, si) => ({ key: sec.label ?? String(si), items: sec.items })),
    ];
    return (
      <TooltipProvider delayDuration={200}>
        <nav ref={nav} aria-label="Разделы" className="flex shrink-0 grow flex-col gap-2">
          {blocks.map((b, bi) => (
            <div key={b.key} className="grid gap-0.5">
              {bi > 0 ? <hr aria-hidden className="mx-2 mt-0 mb-1.5 border-0 border-t" /> : null}
              <ul className="m-0 grid gap-0.5 p-0">
                {b.items.map((x) => {
                  if (!isGroup(x)) return iconRow(x);
                  const open = x.items.some((i) => i.href === active);
                  return (
                    <li key={x.label} className="grid list-none">
                      <DropdownMenu>
                        {tip(
                          x.label,
                          <DropdownMenuTrigger
                            aria-label={x.label}
                            className={cn(
                              itemClass,
                              stripClass,
                              "cursor-pointer border-0 bg-transparent data-[state=open]:bg-accent data-[state=open]:text-foreground",
                              open &&
                                "bg-secondary text-foreground [&>svg]:text-primary before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-sm before:bg-primary",
                            )}
                          >
                            <x.icon strokeWidth={1.75} />
                          </DropdownMenuTrigger>,
                        )}
                        <DropdownMenuContent side="right" align="start" sideOffset={10}>
                          <DropdownMenuLabel>{x.label}</DropdownMenuLabel>
                          {x.items.map((i) => (
                            <DropdownMenuItem
                              key={i.href}
                              asChild
                              className={cn(active === i.href && "bg-secondary font-medium")}
                            >
                              <Link href={i.href} aria-current={active === i.href ? "page" : undefined}>
                                {i.label}
                              </Link>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </TooltipProvider>
    );
  }

  const activeRow = (list: NavItem[], sub = false) => {
    const i = list.find((x) => x.href === active);
    return i ? row(i, sub) : null;
  };

  // Раздел с надписью («Моё») открыт, пока человек его не свернул.
  const fold = (label: string, list: NavItem[], rows: React.ReactNode) => {
    const open = groups[label] !== 0;
    return (
      <Fold
        open={open}
        onToggle={() => setGroup(label, !open)}
        head={<span className="min-w-0 flex-1 truncate">{label}</span>}
        headClass={cn(
          labelClass,
          "flex min-h-11 items-center rounded-md py-1 pr-2 transition-colors duration-160 hover:text-foreground focus-visible:outline-offset-[-2px] md:min-h-7",
        )}
        listClass="m-0 grid gap-0.5 p-0"
        current={activeRow(list)}
      >
        {rows}
      </Fold>
    );
  };

  // Вложенная группа («Служебное») без выбора человека открыта, только когда в ней открытая страница.
  const subFold = (g: NavGroup) => {
    const key = `${g.label}/`;
    const saved = groups[key];
    const open = saved === undefined ? g.items.some((i) => i.href === active) : saved === 1;
    return (
      <Fold
        open={open}
        onToggle={() => setGroup(key, !open)}
        head={
          <>
            <g.icon strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate">{g.label}</span>
          </>
        }
        headClass={itemClass}
        listClass="m-0 mt-0.5 mb-1 ml-[19px] grid gap-0.5 border-l py-0 pr-0 pl-2"
        current={activeRow(g.items, true)}
      >
        {g.items.map((i) => row(i, true))}
      </Fold>
    );
  };

  return (
    <nav ref={nav} aria-label="Разделы" className="flex shrink-0 grow flex-col gap-4">
      <p className="eyebrow px-2 text-[11px] text-primary">{tree.context}</p>

      {pinned.length > 0 ? (
        <div className="grid gap-0.5">
          {fold(
            "Закреплённое",
            pinned,
            pinned.map((i) => row(i)),
          )}
        </div>
      ) : null}

      {tree.sections.map((s, si) => {
        const rows = s.items.map((x) =>
          isGroup(x) ? (
            <li key={x.label} className="list-none">
              {subFold(x)}
            </li>
          ) : (
            row(x)
          ),
        );
        return (
          <div key={s.label ?? si} className="grid gap-0.5">
            {s.label ? (
              fold(s.label, flatItems({ context: "", sections: [s] }), rows)
            ) : (
              <ul className="m-0 grid gap-0.5 p-0">{rows}</ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
