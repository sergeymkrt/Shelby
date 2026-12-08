"use client";

import { richToPlain } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { CheckIcon, DownloadIcon, FileTextIcon, FileTypeIcon, LinkIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export interface DocCardView {
  id: number;
  title: string;
  description: string;
  category: string;
  author: string;
  date: string;
  kind: "pdf" | "docx" | "image" | null;
  open: string | null;
  download: string | null;
}

const field =
  "h-9 w-full rounded-md border border-input bg-muted pr-3 pl-9 text-[15px] text-foreground placeholder:text-muted-foreground";
const chip = (active: boolean) =>
  cn(
    "inline-flex h-8 items-center rounded-full border px-3 text-[13px]",
    active ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground",
  );

function Cover({ d }: { d: DocCardView }) {
  if (d.kind === "image" && d.open)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- файл из бакета через /media
      <img
        src={d.open}
        alt=""
        className="aspect-[4/3] w-full rounded-lg border object-cover"
        loading="lazy"
      />
    );
  const Icon = d.kind === "docx" ? FileTypeIcon : FileTextIcon;
  return (
    <div className="grid aspect-[4/3] w-full place-items-center rounded-lg border bg-muted">
      <span className="grid place-items-center gap-1 text-primary">
        <Icon aria-hidden className="size-10" strokeWidth={1.5} />
        <span className="font-mono text-xs uppercase">{d.kind ?? "файл"}</span>
      </span>
    </div>
  );
}

function CopyLink({ id }: { id: number }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(`${location.origin}/ems/documents/${id}`);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <CheckIcon /> : <LinkIcon />}
      {done ? "Скопировано" : "Ссылка"}
    </Button>
  );
}

export function DocCard({ d }: { d: DocCardView }) {
  return (
    <li className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <Link href={`/ems/documents/${d.id}`} className="grid gap-3 text-foreground no-underline">
        <Cover d={d} />
        <span className="grid gap-1">
          {d.category ? <span className="eyebrow text-[11px] text-primary">{d.category}</span> : null}
          <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">{d.title}</span>
          <span className="text-xs text-muted-foreground">
            {d.author} · {d.date}
          </span>
        </span>
      </Link>
      {d.description ? (
        <p className="m-0 line-clamp-3 text-sm text-muted-foreground">{richToPlain(d.description)}</p>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-1">
        {d.open ? (
          <Button asChild size="sm" variant="secondary">
            <a href={d.open} target="_blank" rel="noreferrer">
              Открыть
            </a>
          </Button>
        ) : null}
        {d.download ? (
          <Button asChild size="sm" variant="ghost">
            <a href={d.download}>
              <DownloadIcon />
              Скачать
            </a>
          </Button>
        ) : null}
        <CopyLink id={d.id} />
      </div>
    </li>
  );
}

/** Реестр (Б3): поиск по названию и описанию, категории — фильтром. */
export function DocRegistry({ docs }: { docs: DocCardView[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const categories = [...new Set(docs.map((d) => d.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "ru"),
  );
  const q = query.trim().toLowerCase();
  const found = docs.filter(
    (d) =>
      (!category || d.category === category) &&
      (!q || [d.title, d.description, d.category, d.author].some((s) => s.toLowerCase().includes(q))),
  );
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {categories.length ? (
          <>
            <button type="button" className={chip(category === null)} onClick={() => setCategory(null)}>
              Все · {docs.length}
            </button>
            {categories.map((c) => (
              <button key={c} type="button" className={chip(category === c)} onClick={() => setCategory(c)}>
                {c}
              </button>
            ))}
          </>
        ) : null}
        <label className="relative ml-auto w-full max-w-xs">
          <span className="sr-only">Поиск документов</span>
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Название или описание"
            className={field}
          />
        </label>
      </div>
      {found.length ? (
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {found.map((d) => (
            <DocCard key={d.id} d={d} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {docs.length ? "Ничего не нашли." : "Опубликованных документов пока нет."}
        </p>
      )}
    </div>
  );
}
