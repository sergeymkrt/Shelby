"use client";

import {
  PUNISHMENT_LIMITS,
  PUNISHMENT_TRACK_TITLE,
  PUNISHMENT_TRACKS,
  type PunishmentRules,
  type PunishmentTrack,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { savePunishmentRules } from "@/lib/punishment-actions";

/** «Без отдела» не настраивают: сотрудников без отдела не бывает (№85), категория — для старых записей. */
const EDITABLE_TRACKS = PUNISHMENT_TRACKS.filter((t) => t !== "ordinary");

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

/**
 * Настройки взысканий (Ж4): предел строгих выговоров, мера на пределе и срок отработки по
 * категории (отдел, старший состав); что отработать на каждой ступени (№80). Сохранение — новая версия; действует для новых взысканий.
 */
export function PunishmentRulesEditor({ version, initial }: { version: number; initial: PunishmentRules }) {
  const router = useRouter();
  const [rules, setRules] = useState(initial);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const top = PUNISHMENT_LIMITS.limit - 1;
  const setWorkoff = (t: PunishmentTrack, i: number, v: string) =>
    setRules((r) => {
      const w = [...r.workoff[t]];
      while (w.length <= i) w.push("");
      w[i] = v;
      return { ...r, workoff: { ...r.workoff, [t]: w } };
    });
  const setTrack = <K extends "limits" | "hours" | "finalMeasure">(
    key: K,
    t: PunishmentTrack,
    v: PunishmentRules[K][PunishmentTrack],
  ) => setRules((r) => ({ ...r, [key]: { ...r[key], [t]: v } }));

  return (
    <div className="grid gap-5">
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Категория</th>
              <th className="px-3 py-2 font-medium">Предел выговоров</th>
              <th className="px-3 py-2 font-medium">Мера на пределе</th>
              <th className="px-3 py-2 font-medium">Срок отработки, ч</th>
            </tr>
          </thead>
          <tbody>
            {EDITABLE_TRACKS.map((t) => (
              <tr key={t} className="border-t bg-card">
                <td className="px-3 py-2">{PUNISHMENT_TRACK_TITLE[t]}</td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={1}
                    max={PUNISHMENT_LIMITS.limit}
                    value={rules.limits[t]}
                    onChange={(e) => setTrack("limits", t, Number(e.target.value))}
                    aria-label={`${PUNISHMENT_TRACK_TITLE[t]}: предел`}
                    className={cn(field, "w-24 font-mono")}
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    value={rules.finalMeasure[t]}
                    maxLength={PUNISHMENT_LIMITS.measure}
                    onChange={(e) => setTrack("finalMeasure", t, e.target.value)}
                    aria-label={`${PUNISHMENT_TRACK_TITLE[t]}: мера`}
                    className={field}
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={1}
                    max={PUNISHMENT_LIMITS.hours}
                    value={rules.hours[t]}
                    onChange={(e) => setTrack("hours", t, Number(e.target.value))}
                    aria-label={`${PUNISHMENT_TRACK_TITLE[t]}: срок`}
                    className={cn(field, "w-24 font-mono")}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          Что отработать на ступени
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Видит сотрудник и проверяющий. На 2-й ступени каждое взыскание отрабатывается отдельно.
        </p>
        {EDITABLE_TRACKS.map((t) => (
          <fieldset key={t} className="m-0 grid gap-3 rounded-xl border bg-card p-4">
            <legend className="px-1 text-sm font-semibold">{PUNISHMENT_TRACK_TITLE[t]}</legend>
            {Array.from({ length: Math.min(Math.max(rules.limits[t] - 1, 0), top) }, (_, i) => (
              <label key={i} className="grid gap-1.5">
                <span className="text-sm text-muted-foreground">
                  {i + 1}/{rules.limits[t]}
                </span>
                <textarea
                  rows={2}
                  maxLength={PUNISHMENT_LIMITS.workoff}
                  value={rules.workoff[t][i] ?? ""}
                  onChange={(e) => setWorkoff(t, i, e.target.value)}
                  className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm"
                />
              </label>
            ))}
            <p className="m-0 text-sm text-muted-foreground">
              {rules.limits[t]}/{rules.limits[t]} — {rules.finalMeasure[t] || "мера не указана"}
            </p>
          </fieldset>
        ))}
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Пояснение</span>
          <textarea
            rows={2}
            maxLength={PUNISHMENT_LIMITS.note}
            value={rules.note}
            onChange={(e) => setRules((r) => ({ ...r, note: e.target.value }))}
            className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm"
          />
        </label>
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await savePunishmentRules(version, rules);
              setResult(r);
              if (r.ok) router.refresh();
            })
          }
        >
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
    </div>
  );
}
