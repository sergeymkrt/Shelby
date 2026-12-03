"use client";

import { Avatar as A } from "radix-ui";
import { cn } from "../lib/utils";

/** Аватар Discord с инициалами на случай, если картинки нет или она не загрузилась. */
export function Avatar({
  src,
  initials,
  className,
}: {
  src?: string | null;
  initials: string;
  className?: string;
}) {
  return (
    <A.Root
      className={cn(
        "relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary",
        className,
      )}
    >
      {src ? <A.Image src={src} alt="" className="size-full object-cover" /> : null}
      <A.Fallback className="font-display text-xs font-bold text-foreground">{initials}</A.Fallback>
    </A.Root>
  );
}
