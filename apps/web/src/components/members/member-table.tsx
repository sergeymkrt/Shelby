"use client";

import { EMS_DEPARTMENTS } from "@shelby/core/site";
import { Avatar } from "@shelby/ui/avatar";
import { Button } from "@shelby/ui/button";
import Link from "next/link";
import { useState } from "react";
import { FilterFold } from "@/components/filter-fold";
import { control } from "@/components/work/fields";

export interface MemberView {
  discordId: string;
  name: string;
  initials: string;
  username: string;
  staticId: string | null;
  avatarUrl: string | null;
  employee: boolean;
  departments: string[];
  positions: string[];
  rank: number | null;
  joined: string | null;
}

const POSITIONS = [
  ["Chief Doctor", "CD, DCD, ACD"],
  ["Куратор", "Куратор"],
  ["Head", "Head"],
  ["Dep Head", "Dep Head"],
  ["Инструктор", "Инструктор"],
] as const;
const HEADS = ["Сотрудник", "Static", "Отдел", "Должность", "Ранг", "На сервере с"];
const PAGE = 100;

/** «Head PM» — не «Dep Head PM»; «Chief Doctor» — и заместители. */
const hasPosition = (p: MemberView, what: string) =>
  p.positions.some((t) => (what === "Chief Doctor" ? t.endsWith(what) : t.startsWith(what)));

/** Участники сервера EMS: поиск и фильтры по отделу, должности и рангу. */
export function MemberTable({ people }: { people: MemberView[] }) {
  const outsiders = people.some((p) => !p.employee);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [position, setPosition] = useState("");
  const [rank, setRank] = useState("");
  const [who, setWho] = useState("staff");
  const [limit, setLimit] = useState(PAGE);
  const q = query.trim().toLowerCase();
  const list = people.filter(
    (p) =>
      (who === "all" || p.employee === (who === "staff")) &&
      (!department || (department === "none" ? !p.departments.length : p.departments.includes(department))) &&
      (!position || (position === "none" ? !p.positions.length : hasPosition(p, position))) &&
      (!rank || (rank === "none" ? p.rank === null : p.rank === Number(rank))) &&
      (!q || [p.name, p.username, p.staticId ?? "", p.discordId].some((s) => s.toLowerCase().includes(q))),
  );

  return (
    <div className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_repeat(4,1fr)]">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Имя, Static или ник Discord"
          aria-label="Поиск"
          className={control}
        />
        <FilterFold active={[department, position, rank, who !== "staff"].filter(Boolean).length}>
          <select
            aria-label="Отдел"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className={control}
          >
            <option value="">Все отделы</option>
            {EMS_DEPARTMENTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
            <option value="none">Без отдела</option>
          </select>
          <select
            aria-label="Должность"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            className={control}
          >
            <option value="">Все должности</option>
            {POSITIONS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
            <option value="none">Без должности</option>
          </select>
          <select
            aria-label="Ранг"
            value={rank}
            onChange={(e) => setRank(e.target.value)}
            className={control}
          >
            <option value="">Все ранги</option>
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} ранг
              </option>
            ))}
            <option value="none">Без ранга</option>
          </select>
          {outsiders ? (
            <select
              aria-label="Кого показать"
              value={who}
              onChange={(e) => setWho(e.target.value)}
              className={control}
            >
              <option value="staff">Сотрудники</option>
              <option value="other">Не сотрудники</option>
              <option value="all">Все на сервере</option>
            </select>
          ) : null}
        </FilterFold>
      </div>
      <p className="m-0 text-sm text-muted-foreground">Найдено: {list.length}</p>
      {list.length ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="phone-cards w-full border-collapse text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground">
              <tr>
                {HEADS.map((h) => (
                  <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.slice(0, limit).map((p) => (
                <tr key={p.discordId} className="row-link border-t bg-card hover:bg-accent/40">
                  <td data-phone="wide" className="px-3 py-2">
                    <Link
                      href={`/ems/work/members/${p.discordId}`}
                      prefetch={false}
                      className="row-link-main flex items-center gap-3 text-foreground no-underline hover:underline"
                    >
                      <Avatar src={p.avatarUrl} initials={p.initials} />
                      <span className="grid min-w-0">
                        <span className="font-semibold">{p.name}</span>
                        <span className="text-xs text-muted-foreground">@{p.username}</span>
                      </span>
                    </Link>
                  </td>
                  <td
                    data-label="Static"
                    data-phone={p.staticId ? undefined : "hide"}
                    className="px-3 py-2 font-mono"
                  >
                    {p.staticId ?? "—"}
                  </td>
                  <td data-phone={p.departments.length ? undefined : "hide"} className="px-3 py-2">
                    {p.departments.join(", ") || "—"}
                  </td>
                  <td className="px-3 py-2">
                    {p.positions.join(", ") || (p.employee ? "Сотрудник" : "Не сотрудник")}
                  </td>
                  <td
                    data-label="Ранг"
                    data-phone={p.rank === null ? "hide" : undefined}
                    className="px-3 py-2 font-mono"
                  >
                    {p.rank ?? "—"}
                  </td>
                  <td
                    data-phone="hide"
                    className="px-3 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground"
                  >
                    {p.joined ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Никого не нашли.</p>
      )}
      {list.length > limit ? (
        <Button variant="secondary" className="justify-self-start" onClick={() => setLimit(limit + PAGE)}>
          Показать ещё
        </Button>
      ) : null}
    </div>
  );
}
