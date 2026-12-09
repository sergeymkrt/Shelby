"use client";

import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { SearchIcon } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { issueLicense, type LicenseResult, saveLicenseTerm } from "@/lib/license-actions";

export interface LicenseRowView {
  id: number;
  number: string;
  holderName: string;
  staticId: string;
  issuedAt: string;
  expiresAt: string;
  status: "valid" | "expired" | "revoked";
  statusTitle: string;
  /** Кто выдал — только старшему составу. */
  issuedBy: string | null;
}

const field =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground placeholder:text-muted-foreground";
const chip = (active: boolean) =>
  cn(
    "inline-flex h-8 items-center rounded-full border px-3 text-[13px]",
    active ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground",
  );
const STATUS_CLASS: Record<LicenseRowView["status"], string> = {
  valid: "text-primary",
  expired: "text-muted-foreground",
  revoked: "text-destructive",
};

function Message({ r }: { r: LicenseResult | null }) {
  if (!r) return null;
  return (
    <p role="status" className={cn("m-0 text-sm", r.ok ? "text-foreground" : "text-destructive")}>
      {r.message}
    </p>
  );
}

/** Выдать лицензию: срок — из настройки, номер — следующий по порядку. */
export function IssueLicense({ term }: { term: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<LicenseResult | null>(null);
  if (!open)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => setOpen(true)}>Выдать лицензию</Button>
        <Message r={result} />
      </div>
    );
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => {
          const r = await issueLicense({
            name: data.get("name"),
            staticId: data.get("staticId"),
            discordId: data.get("discordId"),
            note: data.get("note"),
          });
          setResult(r);
          if (r.ok) setOpen(false);
        });
      }}
    >
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Имя и фамилия</span>
        <input name="name" required maxLength={64} className={field} />
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Static ID</span>
        <input
          name="staticId"
          required
          inputMode="numeric"
          pattern="\d{1,10}"
          className={cn(field, "font-mono")}
        />
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Discord ID</span>
        <input name="discordId" inputMode="numeric" pattern="\d{17,20}" className={cn(field, "font-mono")} />
        <span className="text-xs text-muted-foreground">
          Необязательно: тогда владелец сам скачает лицензию.
        </span>
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Основание</span>
        <input
          name="note"
          maxLength={500}
          placeholder="Ссылка на заявление или комментарий"
          className={field}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          Выдать на {term} дн.
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Отмена
        </Button>
        <Message r={result} />
      </div>
    </form>
  );
}

/** Срок новых лицензий и продлений: CD/DCD и техадминистратор. */
export function LicenseTerm({ term }: { term: number }) {
  const [value, setValue] = useState(String(term));
  const [pending, start] = useTransition();
  const [result, setResult] = useState<LicenseResult | null>(null);
  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setResult(await saveLicenseTerm(value)));
      }}
    >
      <label className="flex items-center gap-2 text-sm">
        Срок лицензии
        <input
          type="number"
          min={1}
          max={365}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={cn(field, "h-9 w-20 font-mono")}
        />
        дней
      </label>
      <Button type="submit" size="sm" variant="secondary" disabled={pending || value === String(term)}>
        Сохранить
      </Button>
      <Message r={result} />
    </form>
  );
}

/** Реестр (Б5): поиск по номеру, имени и Static, фильтр по статусу. */
export function LicenseRegistry({ rows, staff }: { rows: LicenseRowView[]; staff: boolean }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<LicenseRowView["status"] | "all">("all");
  const q = query.trim().toLowerCase().replace(/^№\s*/, "");
  const found = rows.filter(
    (r) =>
      (status === "all" || r.status === status) &&
      (!q || [r.number, String(r.id), r.holderName, r.staticId].some((s) => s.toLowerCase().includes(q))),
  );
  const filters = [
    ["all", "Все"],
    ["valid", "Действительные"],
    ["expired", "Истекли"],
    ["revoked", "Отозваны"],
  ] as const;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {filters.map(([k, label]) => (
          <button key={k} type="button" className={chip(status === k)} onClick={() => setStatus(k)}>
            {label} · {k === "all" ? rows.length : rows.filter((r) => r.status === k).length}
          </button>
        ))}
        <label className="relative ml-auto w-full max-w-xs">
          <span className="sr-only">Поиск по реестру</span>
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Номер, имя или Static"
            className={cn(field, "h-9 pl-9")}
          />
        </label>
      </div>
      {found.length ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-4 py-3 font-medium">№</th>
                <th className="px-4 py-3 font-medium">Владелец</th>
                <th className="px-4 py-3 font-medium">Static</th>
                <th className="px-4 py-3 font-medium">Выдана</th>
                <th className="px-4 py-3 font-medium">До</th>
                <th className="px-4 py-3 font-medium">Статус</th>
                {staff ? <th className="px-4 py-3 font-medium">Выдал</th> : null}
              </tr>
            </thead>
            <tbody>
              {found.map((r) => (
                <tr key={r.id} className="row-link border-b last:border-b-0 hover:bg-accent">
                  <td className="px-4 py-3 font-mono">
                    <Link
                      href={`/ems/licenses/${r.id}`}
                      className="row-link-main text-amber-300 no-underline hover:underline"
                    >
                      {r.number}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{r.holderName}</td>
                  <td className="px-4 py-3 font-mono">{r.staticId}</td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap">{r.issuedAt}</td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap">{r.expiresAt}</td>
                  <td className={cn("px-4 py-3 font-semibold whitespace-nowrap", STATUS_CLASS[r.status])}>
                    {r.statusTitle}
                  </td>
                  {staff ? <td className="px-4 py-3 text-muted-foreground">{r.issuedBy ?? "—"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {rows.length ? "Ничего не нашли." : "Лицензий пока не выдавали."}
        </p>
      )}
    </div>
  );
}
