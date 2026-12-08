"use client";

import { cn } from "@shelby/ui/utils";
import { BookOpenIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { mediaUrl } from "@/lib/media-url";
import { RichLine } from "@/components/content/rich-text";

export interface KbCardView {
  id: number;
  title: string;
  summary: string;
  category: string;
  coverKey: string | null;
  sections: string[];
  updated: string;
  /** Текст без разметки: для поиска. */
  text: string;
}

const field =
  "h-9 w-full rounded-md border border-input bg-muted pr-3 pl-9 text-[15px] text-foreground placeholder:text-muted-foreground";
const chip = (active: boolean) =>
  cn(
    "inline-flex h-8 items-center rounded-full border px-3 text-[13px]",
    active ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground",
  );

/** Каталог статей раздела: поиск по заголовку и тексту, категории — фильтром. */
export function KbCatalog({
  articles,
  categories: order,
  empty,
}: {
  articles: KbCardView[];
  /** Категории раздела по порядку; пустые не показываем. */
  categories: string[];
  empty: string;
}) {
  const [query, setQuery] = useState("");
  const [picked, setCategory] = useState<string | null>(null);
  const categories = order.filter((c) => articles.some((a) => a.category === c));
  // Категорию переименовали или убрали — фильтр сбрасывается.
  const category = picked && categories.includes(picked) ? picked : null;
  const q = query.trim().toLowerCase();
  const found = articles.filter(
    (a) =>
      (!category || a.category === category) &&
      (!q || [a.title, a.summary, a.category, a.text].some((s) => s.toLowerCase().includes(q))),
  );
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {categories.length ? (
          <>
            <button type="button" className={chip(category === null)} onClick={() => setCategory(null)}>
              Все · {articles.length}
            </button>
            {categories.map((c) => (
              <button key={c} type="button" className={chip(category === c)} onClick={() => setCategory(c)}>
                {c}
              </button>
            ))}
          </>
        ) : null}
        <label className="relative w-full sm:ml-auto sm:max-w-xs">
          <span className="sr-only">Поиск по базе знаний</span>
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Заголовок или текст"
            className={field}
          />
        </label>
      </div>
      {found.length ? (
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {found.map((a) => (
            <li key={a.id}>
              <Link
                href={`/ems/kb/${a.id}`}
                className="grid h-full content-start gap-3 rounded-xl border bg-card p-4 text-foreground no-underline hover:border-primary/50"
              >
                {a.coverKey ? (
                  // eslint-disable-next-line @next/next/no-img-element -- картинка через /media
                  <img
                    src={mediaUrl(a.coverKey)}
                    alt=""
                    className="aspect-[16/9] w-full rounded-lg border object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="grid aspect-[16/9] w-full place-items-center rounded-lg border bg-muted text-primary">
                    <BookOpenIcon aria-hidden className="size-8" strokeWidth={1.5} />
                  </div>
                )}
                <span className="grid gap-1">
                  {a.category ? <span className="eyebrow text-[11px] text-primary">{a.category}</span> : null}
                  <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">
                    {a.title}
                  </span>
                  {a.summary ? (
                    <span className="line-clamp-3 text-sm text-muted-foreground">
                      <RichLine text={a.summary} links={false} />
                    </span>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {a.sections.join(" · ")} · {a.updated}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{articles.length ? "Ничего не нашли." : empty}</p>
      )}
    </div>
  );
}
