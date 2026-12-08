"use client";

import { PROMOTION_TERM_MAX, PROMOTION_TERM_RANKS, type PromotionTerms } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type NormsResult, savePromotionTerms } from "@/lib/norm-actions";

/** Общие крайние сроки повышения (№78). Пустое поле — срока нет. Сохранение — новая версия. */
export function PromotionTermsEditor({ version, initial }: { version: number; initial: PromotionTerms }) {
  const router = useRouter();
  const [days, setDays] = useState(initial.days);
  const [result, setResult] = useState<NormsResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await savePromotionTerms(version, { days });
          setResult(r);
          if (r.ok) router.refresh();
        });
      }}
    >
      <section className="grid gap-3 rounded-xl border bg-card p-5">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          За сколько дней нужно повыситься
        </h2>
        <p className="m-0 max-w-3xl text-sm text-muted-foreground">
          Для всех отделов, кроме старшего состава. Срок — до 23:59 МСК последнего дня, день получения ранга
          не считается. Сотрудник видит срок в «Отчётности и ранге» и календаре, просроченные — в «Кадровых
          действиях». Взыскание сайт сам не выдаёт.
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {PROMOTION_TERM_RANKS.map((rank, i) => (
            <label key={rank} className="grid gap-1.5">
              <span className="font-mono text-sm">
                {rank} → {rank + 1}
              </span>
              <input
                type="number"
                min={1}
                max={PROMOTION_TERM_MAX}
                step={1}
                value={days[i] ?? ""}
                placeholder="—"
                onChange={(e) =>
                  setDays(
                    days.map((d, k) => (k === i ? (e.target.value ? Number(e.target.value) : null) : d)),
                  )
                }
                aria-label={`Дней на повышение ${rank} → ${rank + 1}`}
                className="h-9 w-full rounded-md border border-input bg-muted px-3 font-mono text-sm text-foreground"
              />
            </label>
          ))}
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || JSON.stringify(days) === JSON.stringify(initial.days)}>
          Сохранить новую версию
        </Button>
        {result ? (
          <span
            role={result.ok ? "status" : "alert"}
            className={`text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {result.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
