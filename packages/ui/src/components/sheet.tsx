"use client";

import { XIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/utils";

/** Sheet shadcn/ui (Radix Dialog) в стиле `sh-sheet`: мобильное меню слева, фильтры справа. */
export const Sheet = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;

export function SheetContent({
  side = "right",
  title,
  className,
  children,
  ...props
}: React.ComponentProps<typeof Dialog.Content> & { side?: "left" | "right"; title: string }) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgba(12,11,10,0.72)] backdrop-blur-[2px] data-[state=open]:animate-[sh-fade_240ms_var(--ease)]" />
      <Dialog.Content
        className={cn(
          "fixed inset-y-0 z-50 flex flex-col bg-popover text-popover-foreground shadow-pop outline-none",
          side === "left"
            ? "left-0 w-[min(88%,320px)] border-r data-[state=open]:animate-[sh-slide-l_240ms_var(--ease)]"
            : "right-0 w-[min(100%,400px)] border-l data-[state=open]:animate-rise",
          className,
        )}
        {...props}
      >
        <div className="flex min-h-14 items-center justify-between gap-3 border-b pr-3 pl-5">
          <Dialog.Title className="font-display text-[17px] font-semibold tracking-[-0.01em]">
            {title}
          </Dialog.Title>
          <Dialog.Close className="grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <XIcon className="size-5" strokeWidth={1.75} />
            <span className="sr-only">Закрыть</span>
          </Dialog.Close>
        </div>
        <Dialog.Description className="sr-only">{title}</Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
