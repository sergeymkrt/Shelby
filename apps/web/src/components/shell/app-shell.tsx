import { countUnreadNotifications } from "@shelby/db/site";
import type * as React from "react";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

/**
 * AppShell (design-system/components/AppShell): Header во всю ширину, левая панель, область страницы.
 * Плотность «кабинета». На телефоне панель уезжает в меню Header.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const { access, profile, discordId } = await getViewer();
  const unread = discordId ? await countUnreadNotifications(getDb(), discordId) : 0;
  return (
    <div className="grid min-h-dvh grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[264px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Перейти к содержимому
      </a>
      <Header viewer={access} profile={profile} unread={unread} />
      <aside className="scrollbar-thin sticky top-14 hidden h-[calc(100dvh-56px)] flex-col overflow-x-hidden overflow-y-auto border-r bg-ink-900 px-3 py-4 md:flex">
        <Sidebar viewer={access} />
      </aside>
      <main
        id="main"
        className="grid w-full max-w-[1280px] content-start gap-5 px-4 pt-4 pb-12 md:gap-6 md:px-8 md:pt-6 md:pb-20 [&>*]:min-w-0"
      >
        {children}
      </main>
    </div>
  );
}
