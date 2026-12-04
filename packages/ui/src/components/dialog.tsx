"use client";

import { XIcon } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/utils";

/** Dialog shadcn/ui в стиле `sh-sheet`: окно по центру, например полный прейскурант на Б1. */
export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  className,
  children,
  ...props
}: React.ComponentProps<typeof D.Content> & { title: string; description?: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-[rgba(12,11,10,0.72)] backdrop-blur-[2px] data-[state=open]:animate-[sh-fade_240ms_var(--ease)]" />
      <D.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[min(88dvh,860px)] w-[min(94vw,880px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-popover text-popover-foreground shadow-pop outline-none",
          "data-[state=open]:animate-rise",
          className,
        )}
        {...props}
      >
        <div className="flex min-h-14 items-center justify-between gap-3 border-b pr-3 pl-5">
          <D.Title className="font-display text-[17px] font-semibold tracking-[-0.01em]">{title}</D.Title>
          <D.Close className="grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <XIcon className="size-5" strokeWidth={1.75} />
            <span className="sr-only">Закрыть</span>
          </D.Close>
        </div>
        <D.Description className={description ? "px-5 pt-3 text-sm text-muted-foreground" : "sr-only"}>
          {description ?? title}
        </D.Description>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
