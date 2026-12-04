"use client";

import { cn } from "@shelby/ui/utils";
import type * as React from "react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { SIDEBAR_COOKIE } from "./sidebar-cookie";

const SidebarContext = createContext<{ collapsed: boolean; toggle: () => void }>({
  collapsed: false,
  toggle: () => {},
});

export const useSidebar = () => useContext(SidebarContext);

/** Сетка AppShell: ширина левой панели на компьютере — 264px или полоса иконок 64px. */
export function ShellFrame({
  initialCollapsed,
  children,
}: {
  initialCollapsed: boolean;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      document.cookie = next
        ? `${SIDEBAR_COOKIE}=collapsed; path=/; max-age=31536000; samesite=lax`
        : `${SIDEBAR_COOKIE}=; path=/; max-age=0; samesite=lax`;
      return next;
    });
  }, []);
  const value = useMemo(() => ({ collapsed, toggle }), [collapsed, toggle]);

  return (
    <SidebarContext.Provider value={value}>
      <div
        data-collapsed={collapsed || undefined}
        className={cn(
          "group/shell grid min-h-dvh grid-rows-[auto_minmax(0,1fr)] transition-[grid-template-columns] duration-200 motion-reduce:transition-none",
          collapsed ? "md:grid-cols-[64px_minmax(0,1fr)]" : "md:grid-cols-[264px_minmax(0,1fr)]",
        )}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}
