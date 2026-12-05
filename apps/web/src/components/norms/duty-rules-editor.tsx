"use client";

import { DUTY_LIMITS, type DutyRules } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveDutyRules } from "@/lib/duty-actions";

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

/** Дежурства (Ж4): через сколько часов бот закрывает забытое дежурство, пояснение на странице. */
export function DutyRulesEditor({ version, initial }: { version: number; initial: DutyRules }) {
  const router = useRouter();
  const [hours, setHours] = useState(String(initial.autoCloseHours));
  const [note, setNote] = useState(initial.note);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveDutyRules(version, { autoCloseHours: Number(hours), note });
      setResult(r);
      if (r.ok) router.refresh();
    });

  return (
    <div className="grid gap-5">
      <label className="grid gap-1.5 sm:max-w-xs">
        <span className="text-sm font-medium">Закрыть забытое дежурство через, часов</span>
        <input
          type="number"
          min={1}
          max={DUTY_LIMITS.autoCloseHours}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          className={cn(field, "font-mono")}
        />
        <span className="text-xs text-muted-foreground">
          Бот закроет его концом «начало + столько часов» с пометкой; сотрудник получит уведомление.
        </span>
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Пояснение на странице дежурств</span>
        <textarea
          rows={2}
          maxLength={DUTY_LIMITS.note}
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
