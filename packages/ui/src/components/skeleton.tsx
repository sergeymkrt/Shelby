import type * as React from "react";
import { cn } from "../lib/utils";

/** Skeleton: «дыхание» на время загрузки (единственная зацикленная анимация кроме пульса «на вызове»). */
export function Skeleton({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      aria-hidden
      className={cn("block h-3.5 animate-breathe rounded-sm bg-ink-800", className)}
      {...props}
    />
  );
}
