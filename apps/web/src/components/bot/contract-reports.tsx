"use client";

import { Button } from "@shelby/ui/button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reviewReport } from "@/lib/contract-actions";
import type { ReportRow } from "@/lib/contracts-admin";
import { REPORT_STATUSES } from "@/lib/contracts-shared";

const control =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-50";

const STATUS_CLASS: Record<ReportRow["status"], string> = {
  PENDING: "bg-muted text-foreground",
  APPROVED: "bg-success/15 text-success",
  REJECTED: "bg-destructive/15 text-destructive",
};

const when = (iso: string) => {
  const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("ru-RU", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Moscow",
      });
};

/** Отчёты контрактов: фильтр, доказательства, одобрение и отказ по правилам настроек. */
export function ContractReports({
  rows,
  total,
  page,
  pages,
  filter,
  categories,
  members,
}: {
  rows: ReportRow[];
  total: number;
  page: number;
  pages: number;
  filter: { status: string; category: string; member: string };
  categories: { id: number; name: string }[];
  members: { discordId: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ id: number; ok: boolean; message: string } | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [reason, setReason] = useState("");

  const act = (id: number, decision: "approve" | "reject") =>
    start(async () => {
      const res = await reviewReport(id, decision, reason);
      setResult({ id, ...res });
      if (res.ok) {
        setRejecting(null);
        setReason("");
        router.refresh();
      }
    });

  const pageHref = (p: number) => {
    const q = new URLSearchParams({ view: "reports", ...filter, page: String(p) });
    for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
    return `?${q}`;
  };

  return (
    <div className="grid gap-4">
      <form method="get" className="grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-4 sm:items-end">
        <input type="hidden" name="view" value="reports" />
        <label className="grid gap-1 text-sm">
          Статус
          <select name="status" defaultValue={filter.status} className={control}>
            <option value="">Все</option>
            {Object.entries(REPORT_STATUSES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Категория
          <select name="category" defaultValue={filter.category} className={control}>
            <option value="">Все</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Участник
          <select name="member" defaultValue={filter.member} className={control}>
            <option value="">Все</option>
            {members.map((m) => (
              <option key={m.discordId} value={m.discordId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline">
          Показать
        </Button>
      </form>

      <p className="m-0 text-sm text-muted-foreground">Найдено: {total}.</p>

      <ul className="m-0 grid list-none gap-2 p-0">
        {rows.map((r) => (
          <li key={r.id} className="grid gap-2 rounded-xl border bg-card p-4 text-sm sm:grid-cols-[1fr_auto]">
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">#{r.id}</span>
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[r.status]}`}>
                  {REPORT_STATUSES[r.status]}
                  {r.paid ? (r.status === "APPROVED" ? " · выплачен" : " · закрыт") : ""}
                </span>
                <span className="text-muted-foreground">{when(r.createdAt)}</span>
              </div>
              <span>
                {r.memberName ?? r.memberId} · Static {r.staticId}
              </span>
              <span>
                {r.what}
                {r.unit ? ` · ${r.quantity} ${r.unit}` : r.quantity !== 1 ? ` · ×${r.quantity}` : ""} ·{" "}
                <span className="font-medium">{r.amount}</span>
              </span>
              {r.reviewerName ? (
                <span className="text-muted-foreground">
                  Рассмотрел: {r.reviewerName}
                  {r.reviewedAt ? `, ${when(r.reviewedAt)}` : ""}
                </span>
              ) : null}
              {r.reason ? <span className="text-muted-foreground">Причина: {r.reason}</span> : null}
              {r.status === "PENDING" ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button type="button" size="sm" disabled={pending} onClick={() => act(r.id, "approve")}>
                    Одобрить
                  </Button>
                  {rejecting === r.id ? (
                    <>
                      <input
                        className={`${control} max-w-80`}
                        value={reason}
                        maxLength={1000}
                        placeholder="Причина отказа"
                        aria-label={`Причина отказа для отчёта #${r.id}`}
                        onChange={(e) => setReason(e.target.value)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={pending}
                        onClick={() => act(r.id, "reject")}
                      >
                        Отклонить
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(null)}>
                        Отмена
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        setRejecting(r.id);
                        setReason("");
                      }}
                    >
                      Отклонить…
                    </Button>
                  )}
                </div>
              ) : null}
              {result?.id === r.id ? (
                <p
                  role={result.ok ? "status" : "alert"}
                  className={`m-0 ${result.ok ? "text-success" : "text-destructive"}`}
                >
                  {result.message}
                </p>
              ) : null}
            </div>
            {r.image ? (
              <a href={r.image} target="_blank" rel="noreferrer" className="justify-self-start">
                {/* eslint-disable-next-line @next/next/no-img-element -- подписанная ссылка бакета или CDN Discord */}
                <img
                  src={r.image}
                  alt={`Скриншот отчёта #${r.id}`}
                  className="max-h-40 max-w-60 rounded-md border object-cover"
                  loading="lazy"
                />
              </a>
            ) : (
              <span className="text-xs text-muted-foreground">Без скриншота</span>
            )}
          </li>
        ))}
      </ul>

      {pages > 1 ? (
        <nav className="flex items-center gap-3 text-sm" aria-label="Страницы отчётов">
          {page > 1 ? <Link href={pageHref(page - 1)}>← Назад</Link> : null}
          <span className="text-muted-foreground">
            {page} из {pages}
          </span>
          {page < pages ? <Link href={pageHref(page + 1)}>Дальше →</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
