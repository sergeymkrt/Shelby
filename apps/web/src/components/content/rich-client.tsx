"use client";

import { RICH_MENTION_TITLE, type RichMentionKind } from "@shelby/core/site";
import type * as React from "react";
import { useEffect, useState } from "react";
import { resolveMentions } from "@/lib/mention-actions";

/** Спойлер Discord: скрыт, пока не нажмут. */
export function Spoiler({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (open) return <span className="rounded-sm bg-muted px-0.5">{children}</span>;
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label="Спойлер: показать"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        setOpen(true);
      }}
      className="cursor-pointer rounded-sm bg-ink-700 px-0.5 select-none"
    >
      <span aria-hidden className="invisible">
        {children}
      </span>
    </span>
  );
}

// Имена упоминаний: один запрос на все упоминания страницы, дальше — из памяти.
const names = new Map<string, string | null>();
let queue = new Map<string, (() => void)[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function request(id: string, done: () => void) {
  queue.set(id, [...(queue.get(id) ?? []), done]);
  timer ??= setTimeout(async () => {
    const batch = queue;
    queue = new Map();
    timer = null;
    const found = await resolveMentions([...batch.keys()].slice(0, 100)).catch(() => null);
    for (const [key, callbacks] of batch) {
      if (found) names.set(key, found[key] ?? null);
      callbacks.forEach((f) => f());
    }
  }, 50);
}

/** Упоминание Discord: имя участника, роли или канала; не нашлось — «@участник», «@роль», «#канал». */
export function Mention({ kind, id }: { kind: RichMentionKind; id: string }) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const show = () => alive && setName(names.get(id) ?? null);
    if (names.has(id)) queueMicrotask(show);
    else request(id, show);
    return () => {
      alive = false;
    };
  }, [id]);
  const sign = kind === "channel" ? "#" : "@";
  return (
    <span className="rounded-sm bg-primary/15 px-1 font-medium text-amber-300">
      {name ? `${sign}${name}` : RICH_MENTION_TITLE[kind]}
    </span>
  );
}
