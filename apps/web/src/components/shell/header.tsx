"use client";

import { canOpen, type SiteViewer } from "@shelby/core/site";
import { Avatar } from "@shelby/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@shelby/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@shelby/ui/sheet";
import { cn } from "@shelby/ui/utils";
import {
  BellIcon,
  ChevronDownIcon,
  LifeBuoyIcon,
  LogOutIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  ShieldIcon,
  ShieldOffIcon,
  UserIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { authClient } from "@/lib/auth-client";
import { LoginButton } from "@/components/login-button";
import { sectionOf, type SiteSection } from "@/lib/pages";
import { setViewAsUser } from "@/lib/view-as-actions";
import type { ViewerProfile } from "@/lib/viewer";
import { type NavCounts, Sidebar } from "./sidebar";
import { useSidebar } from "./sidebar-state";
import { FeedbackButton } from "@/components/feedback/feedback-button";

interface TopLink {
  href: string;
  label: string;
  active: (pathname: string, section: SiteSection) => boolean;
}

/**
 * Центр Header (§1.2, изменено 2026-12-08): гостю — «Главная» и «EMS», сотруднику — «Главная» (EMS),
 * техадминистратору — ещё админка. FAMQ вернётся, когда раздел будет готов.
 */
function topLinks(viewer: SiteViewer): TopLink[] {
  if (!canOpen(viewer, "ems"))
    return [
      { href: "/", label: "Главная", active: (_, s) => s === "general" },
      { href: "/ems", label: "EMS", active: (_, s) => s === "ems" },
    ];
  return [
    { href: "/ems/home", label: "Главная", active: (p) => p === "/ems/home" },
    ...(viewer.admin
      ? [
          {
            href: "/admin",
            label: "Администрирование",
            active: (_: string, s: SiteSection) => s === "admin",
          },
        ]
      : []),
  ];
}

const iconBtn =
  "relative inline-grid size-11 md:size-10 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors duration-160 hover:bg-accent hover:text-foreground [&_svg]:size-5";

export function Header({
  viewer,
  counts,
  profile,
  unread,
  adminView = null,
}: {
  viewer: SiteViewer;
  counts: NavCounts;
  profile: ViewerProfile | null;
  /** Непрочитанные уведомления (А5) — число на колокольчике. */
  unread: number;
  /** Техадминистратору: «admin» — с правами, «user» — смотрит по ролям Discord; остальным null. */
  adminView?: "admin" | "user" | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const sidebar = useSidebar();
  const [scrolled, setScrolled] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const navLinks = (onNavigate?: () => void, mobile = false) =>
    topLinks(viewer).map((n) => (
      <Link
        key={n.href}
        href={n.href}
        onClick={onNavigate}
        aria-current={n.active(pathname, sectionOf(pathname, viewer)) ? "page" : undefined}
        className={cn(
          "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-muted-foreground no-underline transition-colors duration-160 hover:bg-accent hover:text-foreground",
          "aria-[current=page]:bg-secondary aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-2px_0_var(--primary)]",
          mobile && "h-11 flex-1 justify-center",
        )}
      >
        {n.label}
      </Link>
    ));

  return (
    <header
      className={cn(
        "sticky top-0 z-40 col-span-full flex h-14 items-center gap-3 border-b bg-ink-900 pr-2 pl-3 md:gap-6 md:pr-4 md:pl-5",
        scrolled && "bg-glass backdrop-blur-[16px]",
      )}
    >
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger className={cn(iconBtn, "-ml-1 md:hidden")} aria-label="Открыть меню">
          <MenuIcon strokeWidth={1.75} />
        </SheetTrigger>
        <SheetContent side="left" title="Меню">
          <div className="flex gap-1 border-b p-3">{navLinks(() => setMenuOpen(false), true)}</div>
          <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4">
            <Sidebar viewer={viewer} counts={counts} onNavigate={() => setMenuOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
      <button
        type="button"
        onClick={sidebar.toggle}
        className={cn(iconBtn, "-ml-1 hidden md:inline-grid")}
        aria-expanded={!sidebar.collapsed}
        aria-label={sidebar.collapsed ? "Развернуть панель" : "Свернуть панель"}
        title={sidebar.collapsed ? "Развернуть панель" : "Свернуть панель"}
      >
        {sidebar.collapsed ? (
          <PanelLeftOpenIcon strokeWidth={1.75} />
        ) : (
          <PanelLeftCloseIcon strokeWidth={1.75} />
        )}
      </button>

      <Link
        href={canOpen(viewer, "ems") ? "/ems/home" : "/"}
        className="font-display text-xl font-extrabold tracking-[-0.04em] text-foreground no-underline"
        aria-label="Shelby — на главную"
      >
        Shelby<span className="text-primary">.</span>
      </Link>

      <nav aria-label="Основное" className="mr-auto hidden gap-0.5 md:flex">
        {navLinks()}
      </nav>

      <div className="ml-auto flex items-center gap-1">
        <Link
          href="/help"
          className={cn(iconBtn, "hidden md:inline-grid")}
          aria-label="Помощь"
          title="Помощь"
        >
          <LifeBuoyIcon strokeWidth={1.75} />
        </Link>

        {viewer.signedIn && profile ? (
          <>
            <FeedbackButton className={cn(iconBtn, "cursor-pointer border-0 bg-transparent")} />
            <Link
              href="/notifications"
              className={iconBtn}
              aria-label={unread ? `Уведомления: непрочитанных ${unread}` : "Уведомления"}
              title="Уведомления"
            >
              <BellIcon strokeWidth={1.75} />
              {unread ? (
                <span
                  aria-hidden
                  className="absolute top-1 right-1 inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 font-mono text-[11px] leading-none font-semibold text-primary-foreground"
                >
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent py-0 pr-2 pl-1 text-sm font-medium text-foreground hover:bg-accent max-md:pr-1">
                <Avatar src={profile.avatarUrl} initials={profile.initials} />
                <span className="max-w-[220px] truncate max-md:hidden">{profile.nick}</span>
                <ChevronDownIcon className="size-4 text-muted-foreground max-md:hidden" strokeWidth={1.75} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground md:hidden">{profile.nick}</div>
                <DropdownMenuItem asChild>
                  <Link href="/profile">
                    <UserIcon strokeWidth={1.75} />
                    Профиль
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="md:hidden">
                  <Link href="/help">
                    <LifeBuoyIcon strokeWidth={1.75} />
                    Помощь
                  </Link>
                </DropdownMenuItem>
                {adminView ? (
                  <DropdownMenuItem
                    onSelect={() =>
                      startTransition(async () => {
                        await setViewAsUser(adminView === "admin");
                        router.refresh();
                      })
                    }
                  >
                    {adminView === "admin" ? (
                      <ShieldOffIcon strokeWidth={1.75} />
                    ) : (
                      <ShieldIcon strokeWidth={1.75} />
                    )}
                    {adminView === "admin"
                      ? "Смотреть без прав техадминистратора"
                      : "Вернуть права техадминистратора"}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() =>
                    startTransition(async () => {
                      await authClient.signOut();
                      router.push("/");
                      router.refresh();
                    })
                  }
                >
                  <LogOutIcon strokeWidth={1.75} />
                  Выйти
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <LoginButton size="sm" variant="secondary" className="ml-1">
            Войти
          </LoginButton>
        )}
      </div>
    </header>
  );
}
