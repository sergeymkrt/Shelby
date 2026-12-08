"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Полоса наверху, пока грузится страница по ссылке: через 150 мс после нажатия, чтобы не мигала на быстрых. */
export function NavProgress() {
  const here = `${usePathname()}?${useSearchParams().toString()}`;
  // Адрес, с которого ушли: сменился — страница загрузилась.
  const [from, setFrom] = useState<string | null>(null);
  const busy = from !== null && from === here;

  useEffect(() => {
    // На window и после React: сюда доходят только переходы внутри сайта, которые взял на себя Next
    // (он отменяет обычный переход); остановленные вопросом о несохранённом не доходят.
    const onClick = (e: MouseEvent) => {
      if (!e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || a.target === "_blank" || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search) return;
      setFrom(here);
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, [here]);

  useEffect(() => {
    if (!busy) return;
    // Переход отменили или он вернул на ту же страницу.
    const t = setTimeout(() => setFrom(null), 15_000);
    return () => clearTimeout(t);
  }, [busy]);

  if (!busy) return null;
  return (
    <div
      role="progressbar"
      aria-label="Страница загружается"
      className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 origin-left bg-primary"
    />
  );
}
