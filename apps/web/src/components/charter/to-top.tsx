"use client";

import { ArrowUpIcon } from "lucide-react";
import { useEffect, useState } from "react";

/** «Наверх» для длинной страницы: появляется, когда прокрутили больше полутора экранов. */
export function ToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 1.5);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!shown) return null;
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0 })}
      className="fixed right-4 bottom-4 z-20 inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border bg-card px-4 text-sm text-foreground hover:border-primary/60"
    >
      <ArrowUpIcon aria-hidden className="size-4" strokeWidth={1.75} />
      Наверх
    </button>
  );
}
