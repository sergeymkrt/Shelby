"use client";

import type { SiteViewer } from "@shelby/core/site";
import { Dialog, DialogContent } from "@shelby/ui/dialog";
import { cn } from "@shelby/ui/utils";
import { SearchIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { control } from "@/components/work/fields";
import { searchJoke } from "@/lib/easter";
import { findPage } from "@/lib/pages";
import { navTree } from "./nav";

export interface SearchEntry {
  group: "page" | "form" | "person";
  href: string;
  label: string;
  hint: string;
}

const GROUP_TITLE = { page: "Страницы", form: "Заявления", person: "Сотрудники" } as const;
const GROUPS = ["page", "form", "person"] as const;
const PER_GROUP = 8;

const norm = (s: string) => s.toLowerCase().replaceAll("ё", "е");
/** Слово начинается с введённого: «от» — «Отчёты», но не «работа». */
const hasWord = (hay: string, w: string) =>
  hay.split(/[^\p{L}\p{N}_]+/u).some((x) => x.startsWith(w)) || hay.split(/\s+/).some((x) => x.startsWith(w));

/** Страницы из меню этого человека: кабинет EMS, общие, админка. */
function pagesOf(viewer: SiteViewer): SearchEntry[] {
  const found = new Map<string, SearchEntry>();
  for (const section of ["ems", "general", ...(viewer.admin ? (["admin"] as const) : [])] as const) {
    const tree = navTree(section, viewer);
    for (const s of tree.sections)
      for (const item of s.items)
        for (const i of item.tabs ?? [item])
          if (i.href !== "/famq" && !found.has(i.href))
            found.set(i.href, {
              group: "page",
              href: i.href,
              label: i.label,
              hint: item.tabs ? item.label : (s.label ?? tree.context),
            });
  }
  return [...found.values()];
}

/** Каждое слово запроса есть в записи; начинающиеся с запроса — первыми. */
function match(entries: SearchEntry[], query: string): SearchEntry[] {
  const q = norm(query.trim());
  const words = q.split(/\s+/);
  const hits = entries.filter((e) => {
    const hay = norm(`${e.label} ${e.hint} ${e.group === "page" ? (findPage(e.href)?.title ?? "") : ""}`);
    return words.every((w) => hasWord(hay, w));
  });
  const score = (e: SearchEntry) =>
    norm(e.label).startsWith(q) ? 0 : words.every((w) => hasWord(norm(e.label), w)) ? 1 : 2;
  return GROUPS.flatMap((g) =>
    hits
      .filter((e) => e.group === g)
      .sort((a, b) => score(a) - score(b))
      .slice(0, PER_GROUP),
  );
}

/** Поиск по сайту в шапке (Ctrl+K): страницы, заявления и сотрудники — только то, что человеку открыто. */
export function Search({ viewer, className }: { viewer: SiteViewer; className?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // По месту клавиши: в русской раскладке это «л».
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyK") return;
      e.preventDefault();
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
        aria-label="Поиск"
        title="Поиск (Ctrl+K)"
      >
        <SearchIcon strokeWidth={1.75} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Поиск"
          className="top-2 max-h-[min(80dvh,640px)] w-[min(96vw,620px)] translate-y-0 md:top-[10vh]"
        >
          <SearchBox viewer={viewer} onGo={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function SearchBox({ viewer, onGo }: { viewer: SiteViewer; onGo: () => void }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const [loaded, setLoaded] = useState<SearchEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const pages = useMemo(() => pagesOf(viewer), [viewer]);

  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/search", { signal: stop.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setLoaded((await r.json()) as SearchEntry[]);
      })
      .catch(() => {
        if (!stop.signal.aborted) setFailed(true);
      });
    return () => stop.abort();
  }, []);

  const hits = useMemo(
    () => (query.trim() ? match([...pages, ...(loaded ?? [])], query) : []),
    [pages, loaded, query],
  );
  const current = Math.min(picked, hits.length - 1);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !hits.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (current + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
      setPicked(next);
      list.current?.querySelector(`#search-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Нажатие на ссылку, а не router.push: так спросит и о несохранённых правках.
      list.current?.querySelector<HTMLAnchorElement>(`#search-${current}`)?.click();
    }
  };

  return (
    <div className="grid gap-3">
      <input
        type="search"
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPicked(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Страница, заявление, имя или Static"
        aria-label="Поиск по сайту"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="search-list"
        aria-activedescendant={hits.length ? `search-${current}` : undefined}
        autoComplete="off"
        className={control}
      />
      <div ref={list} id="search-list" role="listbox" aria-label="Найдено" className="grid gap-3">
        {GROUPS.map((g) => {
          const rows = hits.flatMap((e, n) => (e.group === g ? [{ e, n }] : []));
          return rows.length ? (
            <div key={g} role="group" aria-label={GROUP_TITLE[g]} className="grid gap-0.5">
              <span className="px-3 pb-1 text-xs text-muted-foreground">{GROUP_TITLE[g]}</span>
              {rows.map(({ e, n }) => (
                <Link
                  key={e.href}
                  id={`search-${n}`}
                  href={e.href}
                  prefetch={false}
                  role="option"
                  aria-selected={n === current}
                  onClick={onGo}
                  onMouseMove={() => setPicked(n)}
                  className={cn(
                    "grid min-h-11 content-center rounded-md px-3 py-1.5 text-sm text-foreground no-underline",
                    n === current && "bg-accent",
                  )}
                >
                  <span>{e.label}</span>
                  {e.hint ? <span className="text-xs text-muted-foreground">{e.hint}</span> : null}
                </Link>
              ))}
            </div>
          ) : null;
        })}
      </div>
      <p role="status" className="m-0 text-sm text-muted-foreground empty:hidden">
        {searchJoke(query) ??
          (failed
            ? "Заявления и сотрудники не загрузились: ищем только по страницам."
            : query.trim() && !hits.length
              ? loaded
                ? "Ничего не нашли."
                : "Ищем…"
              : null)}
      </p>
    </div>
  );
}
