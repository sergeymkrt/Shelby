"use client";

import { ABSENCE_LIMITS, BREAK_MAX_MINUTES, type AbsenceRules } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveAbsenceRules } from "@/lib/absence-actions";

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

const num = (v: number | null) => (v === null ? "" : String(v));

/**
 * Настройки отсутствий (Ж4): готовые варианты перерыва и наибольшая длительность каждого вида.
 * Пустое поле — без ограничения (по умолчанию лимитов нет).
 */
export function AbsenceRulesEditor({ version, initial }: { version: number; initial: AbsenceRules }) {
  const router = useRouter();
  const [presets, setPresets] = useState(initial.breakPresets.join(", "));
  const [breakMax, setBreakMax] = useState(num(initial.breakMaxMinutes));
  const [ic, setIc] = useState(num(initial.icMaxDays));
  const [ooc, setOoc] = useState(num(initial.oocMaxDays));
  const [note, setNote] = useState(initial.note);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveAbsenceRules(version, {
        breakPresets: presets
          .split(/[\s,;]+/)
          .filter(Boolean)
          .map(Number),
        breakMaxMinutes: breakMax,
        icMaxDays: ic,
        oocMaxDays: ooc,
        note,
      });
      setResult(r);
      if (r.ok) router.refresh();
    });

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Варианты перерыва, минут</span>
          <input
            value={presets}
            onChange={(e) => setPresets(e.target.value)}
            placeholder="15, 30, 60"
            className={cn(field, "font-mono")}
          />
          <span className="text-xs text-muted-foreground">
            Через запятую, до {ABSENCE_LIMITS.presets}. 1,5 и 2 часа есть всегда — с одобрения HAD.
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Перерыв не дольше, минут</span>
          <input
            type="number"
            min={1}
            max={BREAK_MAX_MINUTES}
            value={breakMax}
            onChange={(e) => setBreakMax(e.target.value)}
            placeholder={String(BREAK_MAX_MINUTES)}
            className={cn(field, "font-mono")}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">IC-отпуск не дольше, дней</span>
          <input
            type="number"
            min={1}
            max={ABSENCE_LIMITS.days}
            value={ic}
            onChange={(e) => setIc(e.target.value)}
            placeholder="без ограничения"
            className={cn(field, "font-mono")}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">OOC-отпуск не дольше, дней</span>
          <input
            type="number"
            min={1}
            max={ABSENCE_LIMITS.days}
            value={ooc}
            onChange={(e) => setOoc(e.target.value)}
            placeholder="без ограничения"
            className={cn(field, "font-mono")}
          />
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Пояснение в форме подачи</span>
        <textarea
          rows={2}
          maxLength={ABSENCE_LIMITS.note}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending} onClick={save}>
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
