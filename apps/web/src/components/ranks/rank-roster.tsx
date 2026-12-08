"use client";

import { Avatar } from "@shelby/ui/avatar";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { SearchIcon } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { type RankResult, setRank } from "@/lib/rank-actions";

export interface RosterView {
  discordId: string;
  name: string;
  initials: string;
  staticId: string | null;
  avatarUrl: string | null;
  departments: string[];
  rank: number | null;
  /** Крайний срок повышения (№78). */
  due: { at: string; overdue: boolean } | null;
  editable: boolean;
}

const RANKS = Array.from({ length: 16 }, (_, i) => i + 1);
const control = "h-9 rounded-md border border-input bg-muted px-2 text-[15px] text-foreground";
const chip = (active: boolean) =>
  cn(
    "inline-flex h-8 items-center rounded-full border px-3 text-[13px]",
    active ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground",
  );

function RankSelect({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={control}
    >
      {RANKS.map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
    </select>
  );
}

/** Выдать ранг тому, у кого его нет: без кадрового аудита (стартовая расстановка). */
function Grant({ p, run }: { p: RosterView; run: Run }) {
  const [rank, setValue] = useState(1);
  return (
    <div className="flex items-center gap-2">
      <RankSelect value={rank} onChange={setValue} label={`Ранг для ${p.name}`} />
      <Button
        size="sm"
        disabled={run.pending}
        onClick={() => run.go(() => setRank(p.discordId, rank, null, ""))}
      >
        Выдать
      </Button>
    </div>
  );
}

/** Сменить ранг: только со ссылкой на сообщение кадрового аудита о повышении. */
function Change({ p, run }: { p: RosterView; run: Run }) {
  const [open, setOpen] = useState(false);
  const [rank, setValue] = useState(Math.min((p.rank ?? 0) + 1, 16));
  const [url, setUrl] = useState("");
  if (!open)
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Сменить ранг
      </Button>
    );
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <RankSelect value={rank} onChange={setValue} label={`Новый ранг для ${p.name}`} />
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="Ссылка на кадровый аудит"
        aria-label="Ссылка на сообщение кадрового аудита"
        className={cn(control, "min-w-[220px] flex-1 px-3 text-sm")}
      />
      <Button
        size="sm"
        disabled={run.pending || !url.trim()}
        onClick={() =>
          run.go(
            () => setRank(p.discordId, rank, p.rank, url),
            () => setOpen(false),
          )
        }
      >
        Сохранить
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Отмена
      </Button>
    </div>
  );
}

interface Run {
  pending: boolean;
  go: (fn: () => Promise<RankResult>, onOk?: () => void) => void;
}

function Row({ p }: { p: RosterView }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<RankResult | null>(null);
  const run: Run = {
    pending,
    go: (fn, onOk) =>
      start(async () => {
        const r = await fn();
        setResult(r);
        if (r.ok) onOk?.();
      }),
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card p-4">
      <Avatar src={p.avatarUrl} initials={p.initials} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Link
          href={`/ems/work/members/${p.discordId}`}
          prefetch={false}
          title="Карточка сотрудника: отдел, должность, история"
          className="justify-self-start max-w-full truncate text-[15px] font-semibold text-foreground no-underline hover:underline"
        >
          {p.name}
        </Link>
        <span className="flex flex-wrap gap-x-3 font-mono text-xs text-muted-foreground">
          {p.staticId ? <span>Static {p.staticId}</span> : null}
          <span>{p.departments.length ? p.departments.join(", ") : "без отдела"}</span>
          {p.due ? (
            <span className={p.due.overdue ? "text-ems-foreground" : undefined}>
              {p.due.overdue ? "срок повышения прошёл" : "повыситься до"} {p.due.at}
            </span>
          ) : null}
        </span>
      </div>
      <span
        className={cn(
          "inline-flex h-7 min-w-16 items-center justify-center rounded-full border px-3 font-mono text-[13px]",
          p.rank === null ? "text-muted-foreground" : "border-primary/50 text-primary",
        )}
      >
        {p.rank === null ? "нет ранга" : `ранг ${p.rank}`}
      </span>
      {p.editable ? p.rank === null ? <Grant p={p} run={run} /> : <Change p={p} run={run} /> : null}
      {result ? (
        <span
          role="status"
          className={cn("basis-full text-sm", result.ok ? "text-foreground" : "text-destructive")}
        >
          {result.message}
        </span>
      ) : null}
    </li>
  );
}

/** Ранги сотрудников: «Без ранга» — стартовая расстановка, «Все» — смена после кадрового аудита. */
export function RankRoster({ people }: { people: RosterView[] }) {
  const missing = people.filter((p) => p.rank === null);
  const [tab, setTab] = useState<"missing" | "overdue" | "all">(missing.length ? "missing" : "all");
  const overdue = people.filter((p) => p.due?.overdue);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = (tab === "missing" ? missing : tab === "overdue" ? overdue : people).filter(
    (p) => !q || [p.name, p.staticId ?? "", ...p.departments].some((s) => s.toLowerCase().includes(q)),
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={chip(tab === "missing")} onClick={() => setTab("missing")}>
          Без ранга · {missing.length}
        </button>
        <button type="button" className={chip(tab === "overdue")} onClick={() => setTab("overdue")}>
          Срок прошёл · {overdue.length}
        </button>
        <button type="button" className={chip(tab === "all")} onClick={() => setTab("all")}>
          Все · {people.length}
        </button>
        <label className="relative ml-auto w-full max-w-xs">
          <span className="sr-only">Поиск</span>
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Имя, Static или отдел"
            className="h-9 w-full rounded-md border border-input bg-muted pr-3 pl-9 text-[15px] text-foreground placeholder:text-muted-foreground"
          />
        </label>
      </div>
      {list.length ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {list.map((p) => (
            <Row key={p.discordId} p={p} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {tab === "missing" && !q
            ? "У всех сотрудников ранг выдан."
            : tab === "overdue" && !q
              ? "Просроченных нет."
              : "Никого не нашли."}
        </p>
      )}
    </div>
  );
}
