"use client";

import { cn } from "@shelby/ui/utils";
import { SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";

/** Фильтры: на телефоне свёрнуты в кнопку с числом выбранных, на компьютере видны всегда. */
export function FilterFold({ active, children }: { active: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex h-11 cursor-pointer items-center gap-2 justify-self-start rounded-md border-0 bg-secondary px-4 text-sm text-secondary-foreground sm:hidden"
      >
        <SlidersHorizontalIcon className="size-4" strokeWidth={1.75} />
        Фильтры{active ? ` · ${active}` : ""}
      </button>
      <div className={cn("contents", !open && "max-sm:hidden")}>{children}</div>
    </>
  );
}
