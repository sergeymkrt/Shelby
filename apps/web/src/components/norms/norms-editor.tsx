"use client";

import {
  hasInstructors,
  hasWeekly,
  NORM_LIMITS,
  type NormScope,
  type Norms,
  POSITION_PROMOTION_ACTIONS,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type NormsResult, saveNorms } from "@/lib/norm-actions";

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

type Num = number | null;
const toNum = (v: string): Num | string => (v.trim() === "" ? null : Number.isNaN(Number(v)) ? v : Number(v));

function NumberInput({
  value,
  onChange,
  label,
  max,
}: {
  value: Num;
  onChange: (v: Num) => void;
  label: string;
  max: number;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      step={1}
      value={value ?? ""}
      onChange={(e) => {
        const v = toNum(e.target.value);
        onChange(typeof v === "string" ? null : v);
      }}
      placeholder="—"
      aria-label={label}
      className={cn(field, "font-mono")}
    />
  );
}

/**
 * Редактор нормативов набора (Ж4): требования к повышению по целевому рангу, минимум недельника. Пустое поле — норматива нет. Сохранение — новая версия.
 */
export function NormsEditor({
  scope,
  version,
  initial,
}: {
  scope: NormScope;
  version: number;
  initial: Norms;
}) {
  const router = useRouter();
  const [norms, setNorms] = useState(initial);
  const [result, setResult] = useState<NormsResult | null>(null);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(norms) !== JSON.stringify(initial);
  const setRank = (to: number, patch: Partial<Norms["ranks"][number]>) =>
    setNorms({ ...norms, ranks: norms.ranks.map((r) => (r.to === to ? { ...r, ...patch } : r)) });

  return (
    <form
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveNorms(scope, version, norms);
          setResult(r);
          if (r.ok) router.refresh();
        });
      }}
    >
      {norms.ranks.length ? (
        <section className="grid gap-3 rounded-xl border bg-card p-5">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Повышение</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Баллы — сумма засчитанных доказательств × вес вопроса (вес задаётся в конструкторе форм). Отчёт за
            невыполнение не блокируется — норматив видят сотрудник и проверяющий.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="h-9 pr-3 font-medium">Повышение</th>
                  <th className="h-9 w-32 pr-3 font-medium">Баллов, не меньше</th>
                  <th className="h-9 font-medium">Пояснение</th>
                </tr>
              </thead>
              <tbody>
                {norms.ranks.map((r) => (
                  <tr key={r.to} className="border-b last:border-b-0">
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">
                      {r.to - 1} → {r.to}
                    </td>
                    <td className="py-2 pr-3">
                      <NumberInput
                        value={r.minPoints}
                        max={NORM_LIMITS.points}
                        label={`Баллы для ${r.to} ранга`}
                        onChange={(v) => setRank(r.to, { minPoints: v })}
                      />
                    </td>
                    <td className="py-2">
                      <input
                        value={r.note}
                        maxLength={NORM_LIMITS.rankNote}
                        onChange={(e) => setRank(r.to, { note: e.target.value })}
                        aria-label={`Пояснение для ${r.to} ранга`}
                        className={field}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          Нормативов и сроков повышения у старшего состава нет: повышают после обзвона на свободное место.
        </p>
      )}

      {hasWeekly(scope) || hasInstructors(scope) ? (
        <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2">
          {hasInstructors(scope) ? (
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">Действий для повышения инструктора</span>
              <NumberInput
                value={norms.instructorActions}
                max={NORM_LIMITS.actions}
                label="Действий для повышения инструктора"
                onChange={(v) => setNorms({ ...norms, instructorActions: v })}
              />
              <span className="text-xs text-muted-foreground">
                Любые служебные действия с прошлого повышения. Пусто — {POSITION_PROMOTION_ACTIONS}, как у
                других должностей.
              </span>
            </label>
          ) : null}
          {hasWeekly(scope) ? (
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">Минимум баллов недельника</span>
              <NumberInput
                value={norms.weeklyMinPoints}
                max={NORM_LIMITS.points}
                label="Минимум баллов недельника"
                onChange={(v) => setNorms({ ...norms, weeklyMinPoints: v })}
              />
            </label>
          ) : null}
        </section>
      ) : null}

      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Пояснение к нормативам</span>
        <textarea
          rows={4}
          maxLength={NORM_LIMITS.note}
          value={norms.note}
          onChange={(e) => setNorms({ ...norms, note: e.target.value })}
          placeholder="Замены действий, особые правила отдела"
          className={cn(field, "h-auto py-2")}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !dirty}>
          Сохранить новую версию
        </Button>
        {result ? (
          <span
            role={result.ok ? "status" : "alert"}
            className={cn("text-sm", result.ok ? "text-success" : "text-ems-foreground")}
          >
            {result.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
