"use client";

import type { EmsHomeBlock, EmsHomeLayout } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon } from "lucide-react";
import type * as React from "react";
import { useState, useTransition } from "react";
import { saveHomeLayout } from "@/lib/home-actions";

export interface HomeBoardBlock {
  id: EmsHomeBlock;
  title: string;
  /** Блок руководства — отдельной панелью, выделен. */
  accent?: boolean;
  content: React.ReactNode;
}

/** Блоки главной EMS: переставить стрелками, свернуть заголовком; состояние сохраняется на сайте. */
export function HomeBoard({ blocks, initial }: { blocks: HomeBoardBlock[]; initial: EmsHomeLayout }) {
  const [layout, setLayout] = useState(initial);
  const [, start] = useTransition();
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const visible = layout.order.filter((id) => byId.has(id));

  const update = (next: EmsHomeLayout) => {
    setLayout(next);
    start(async () => {
      await saveHomeLayout(next);
    });
  };
  const move = (id: EmsHomeBlock, dir: -1 | 1) => {
    const i = visible.indexOf(id);
    const other = visible[i + dir];
    if (!other) return;
    const order = [...layout.order];
    const a = order.indexOf(id);
    const b = order.indexOf(other);
    [order[a], order[b]] = [order[b]!, order[a]!];
    update({ ...layout, order });
  };
  const toggle = (id: EmsHomeBlock) =>
    update({
      ...layout,
      collapsed: layout.collapsed.includes(id)
        ? layout.collapsed.filter((x) => x !== id)
        : [...layout.collapsed, id],
    });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {visible.map((id, i) => {
        const b = byId.get(id)!;
        const open = !layout.collapsed.includes(id);
        const bodyId = `home-block-${id}`;
        return (
          <section
            key={id}
            aria-labelledby={`${bodyId}-title`}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)] rounded-xl border bg-card",
              b.accent && "border-primary/40",
            )}
          >
            <div className="flex items-center gap-1 py-2 pr-2 pl-4">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => toggle(id)}
                className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
              >
                <ChevronDownIcon
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform",
                    !open && "-rotate-90",
                  )}
                />
                <h2
                  id={`${bodyId}-title`}
                  className={cn(
                    "m-0 truncate font-display text-lg font-semibold tracking-[-0.015em]",
                    b.accent && "text-primary",
                  )}
                >
                  {b.title}
                </h2>
              </button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Поднять блок «${b.title}»`}
                disabled={i === 0}
                onClick={() => move(id, -1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Опустить блок «${b.title}»`}
                disabled={i === visible.length - 1}
                onClick={() => move(id, 1)}
              >
                <ArrowDownIcon />
              </Button>
            </div>
            {open ? (
              <div id={bodyId} className="border-t px-4 py-4">
                {b.content}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
