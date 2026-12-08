"use client";

import { cn } from "@shelby/ui/utils";
import { usePathname, useSearchParams } from "next/navigation";
import type * as React from "react";
import { useEffect, useRef } from "react";

/** Строка вкладок: на телефоне прокручивается вбок без полосы, открытая вкладка видна; шире — с переносом. */
export function TabsRow({
  label,
  className = "gap-1 border-b",
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  const nav = useRef<HTMLElement>(null);
  const at = `${usePathname()}?${useSearchParams()}`;
  useEffect(() => {
    const box = nav.current;
    const el = box?.querySelector('[aria-current="page"]');
    if (!box || !el) return;
    const b = box.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (e.left < b.left || e.right > b.right) box.scrollLeft += e.left - b.left;
  }, [at]);
  return (
    <nav ref={nav} aria-label={label} className={cn("tabs-row flex min-w-0 md:flex-wrap", className)}>
      {children}
    </nav>
  );
}
