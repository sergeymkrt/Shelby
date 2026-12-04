"use client";

import { Tooltip as Tip } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/utils";

/** Tooltip shadcn/ui в стиле `sh-menu`: подписи иконок, например в свёрнутой левой панели. */
export const TooltipProvider = Tip.Provider;
export const Tooltip = Tip.Root;
export const TooltipTrigger = Tip.Trigger;

export function TooltipContent({
  className,
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof Tip.Content>) {
  return (
    <Tip.Portal>
      <Tip.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 rounded-md border bg-popover px-2.5 py-1.5 text-sm text-popover-foreground shadow-pop",
          "data-[state$=open]:animate-rise",
          className,
        )}
        {...props}
      />
    </Tip.Portal>
  );
}
