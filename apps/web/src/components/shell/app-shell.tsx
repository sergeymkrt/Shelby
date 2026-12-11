import { isChief } from "@shelby/core/site";
import { countUnreadNotifications, listUnreadLinks } from "@shelby/db/site";
import { cookies } from "next/headers";
import { Suspense } from "react";
import type * as React from "react";
import { LoginButton } from "@/components/login-button";
import { closedPages, unneededPages } from "@/lib/closed-pages";
import { getDb } from "@/lib/db";
import { setViewAsUser } from "@/lib/view-as-actions";
import { reviewCounts } from "@/lib/todo";
import { getViewer } from "@/lib/viewer";
import { AutoRefresh } from "./auto-refresh";
import { EasterEggs } from "./easter-eggs";
import { Header } from "./header";
import { NavProgress } from "./nav-progress";
import { loadPins } from "@/lib/pins";
import { PinsSync } from "./pins";
import { ReadOnVisit } from "./read-on-visit";
import { SectionTabs } from "./section-tabs";
import { Sidebar } from "./sidebar";
import { NAV_GROUPS_COOKIE, parseNavGroups, SIDEBAR_COOKIE } from "./sidebar-cookie";
import { ShellFrame } from "./sidebar-state";

/**
 * AppShell (design-system/components/AppShell): Header во всю ширину, левая панель, область страницы.
 * Плотность «кабинета». На компьютере панель сворачивается в полосу иконок (выбор в cookie),
 * на телефоне уезжает в меню Header.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const [viewer, jar] = await Promise.all([getViewer(), cookies()]);
  const { profile, discordId, realAdmin, viewAsUser } = viewer;
  const access = {
    ...viewer.access,
    closed: [...(await closedPages(viewer)), ...unneededPages(viewer)],
    chief: !!viewer.actor && isChief(viewer.actor),
    departments: [...(viewer.actor?.departments ?? [])],
  };
  // Не ждём: числа у пунктов меню появятся, когда посчитаются.
  const counts = reviewCounts();
  const [unread, unreadLinks, pins] = discordId
    ? await Promise.all([
        countUnreadNotifications(getDb(), discordId),
        listUnreadLinks(getDb(), discordId),
        loadPins(discordId),
      ])
    : [0, [], null];
  return (
    <ShellFrame
      initialCollapsed={jar.get(SIDEBAR_COOKIE)?.value === "collapsed"}
      initialGroups={parseNavGroups(jar.get(NAV_GROUPS_COOKIE)?.value)}
    >
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Перейти к содержимому
      </a>
      <Suspense fallback={null}>
        <NavProgress />
        {discordId ? <AutoRefresh /> : null}
      </Suspense>
      <ReadOnVisit links={unreadLinks} />
      <EasterEggs />
      {discordId ? <PinsSync server={pins} /> : null}
      <Header
        viewer={access}
        counts={counts}
        profile={profile}
        unread={unread}
        adminView={realAdmin ? (viewAsUser ? "user" : "admin") : null}
      />
      {/* Запас снизу: адрес ссылки, который браузер показывает в углу, не закрывает последние пункты. */}
      <aside className="scrollbar-thin sticky top-14 hidden h-[calc(100dvh-56px)] flex-col overflow-x-hidden overflow-y-auto border-r bg-ink-900 px-3 pt-4 pb-12 group-data-collapsed/shell:px-2 md:flex">
        <Sidebar viewer={access} counts={counts} collapsible />
      </aside>
      <main
        id="main"
        className="grid w-full max-w-[1280px] content-start gap-5 px-4 pt-4 pb-12 md:gap-6 md:px-8 md:pt-6 md:pb-20 [&>*]:min-w-0"
      >
        {viewAsUser ? (
          <form
            action={setViewAsUser.bind(null, false)}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/50 bg-card px-4 py-2 text-sm"
          >
            <span>
              Вы смотрите сайт <strong>без прав техадминистратора</strong> — только по своим ролям Discord.
            </span>
            <button
              type="submit"
              className="cursor-pointer border-0 bg-transparent p-0 text-amber-300 hover:underline"
            >
              Вернуть права
            </button>
          </form>
        ) : null}
        {viewer.needsConsent ? (
          <div
            role="note"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/50 bg-card px-4 py-2 text-sm"
          >
            <span>
              Войдите через Discord ещё раз и разрешите сайту видеть вашу карточку на сервере EMS: без этого
              сайт не знает ваших ролей.
            </span>
            <LoginButton size="sm" variant="secondary">
              Войти заново
            </LoginButton>
          </div>
        ) : null}
        <SectionTabs viewer={access} />
        {children}
      </main>
    </ShellFrame>
  );
}
