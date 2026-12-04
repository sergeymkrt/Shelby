"use client";

import { Avatar } from "@shelby/ui/avatar";
import { Button } from "@shelby/ui/button";
import { CheckIcon, CopyIcon, SearchIcon } from "lucide-react";
import { useState } from "react";

export interface LeaderView {
  discordId: string;
  name: string;
  avatarUrl: string | null;
  initials: string;
  staticId: string | null;
  positions: string[];
  departments: string[];
  /** 0–2 — руководство (CD, DCD, ACD), дальше — старший состав. */
  rank: number;
}

const field =
  "h-10 w-full rounded-md border border-input bg-muted pr-3 pl-9 text-[15px] text-foreground placeholder:text-muted-foreground";

function CopyId({ id, name }: { id: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={`Копировать Discord ID: ${name}`}
      onClick={async () => {
        await navigator.clipboard.writeText(id);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied ? "Скопировано" : "Копировать Discord ID"}
    </Button>
  );
}

function Card({ p }: { p: LeaderView }) {
  return (
    <li className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
      <Avatar src={p.avatarUrl} initials={p.initials} className="size-12" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-[15px] font-semibold">{p.name}</span>
        <span className="text-sm text-primary">{p.positions.join(" · ")}</span>
        <span className="flex flex-wrap gap-x-3 font-mono text-xs text-muted-foreground">
          {p.staticId ? <span>Static {p.staticId}</span> : null}
          {p.departments.length ? <span>{p.departments.join(", ")}</span> : null}
        </span>
      </div>
      <CopyId id={p.discordId} name={p.name} />
    </li>
  );
}

/** Б7: поиск по имени, отделу и должности; две группы — руководство и старший состав. */
export function LeaderList({ people }: { people: LeaderView[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const found = q
    ? people.filter((p) =>
        [p.name, p.staticId ?? "", ...p.positions, ...p.departments].some((s) => s.toLowerCase().includes(q)),
      )
    : people;
  const groups = [
    { title: "Руководство", list: found.filter((p) => p.rank <= 2) },
    { title: "Старший состав", list: found.filter((p) => p.rank > 2) },
  ];

  if (!people.length)
    return (
      <div className="grid place-items-center gap-2 rounded-xl border border-dashed p-10 text-center">
        <p className="m-0 font-display text-lg font-semibold">Список пока пуст</p>
        <p className="m-0 text-sm text-muted-foreground">
          Он строится по ролям на сервере EMS: появится, когда бот EMS увидит роли руководства и High Staff.
        </p>
      </div>
    );

  return (
    <div className="grid gap-6">
      <label className="relative max-w-md">
        <span className="sr-only">Поиск</span>
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Имя, отдел или должность"
          className={field}
        />
      </label>
      {q && !found.length ? <p className="m-0 text-sm text-muted-foreground">Никого не нашли.</p> : null}
      {groups.map((g) =>
        g.list.length ? (
          <section key={g.title} className="grid gap-3">
            <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{g.title}</h2>
            <ul className="m-0 grid list-none gap-2 p-0 lg:grid-cols-2">
              {g.list.map((p) => (
                <Card key={p.discordId} p={p} />
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
