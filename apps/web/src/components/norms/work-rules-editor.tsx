"use client";

import { WORK_LIMITS, type WorkRules } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveWorkRules } from "@/lib/work-actions";

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

/** Настройки контроля работы (Ж4, Q18): срок ответа на запрос, готовые периоды, пояснение. */
export function WorkRulesEditor({ version, initial }: { version: number; initial: WorkRules }) {
  const router = useRouter();
  const [hours, setHours] = useState(String(initial.responseHours));
  const [presets, setPresets] = useState(initial.periodPresets.join(", "));
  const [note, setNote] = useState(initial.note);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveWorkRules(version, {
        responseHours: hours,
        periodPresets: presets
          .split(/[\s,;]+/)
          .filter(Boolean)
          .map(Number),
        note,
      });
      setResult(r);
      if (r.ok) router.refresh();
    });

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Срок ответа по умолчанию, часов</span>
          <input
            type="number"
            min={1}
            max={WORK_LIMITS.responseHours}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            className={cn(field, "font-mono")}
          />
          <span className="text-xs text-muted-foreground">
            Инициатор может поменять его в запросе. Нет ответа в срок — уведомление инициатору. Взыскание само
            не выдаётся.
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Готовые периоды запроса, минут</span>
          <input
            value={presets}
            onChange={(e) => setPresets(e.target.value)}
            placeholder="30, 60"
            className={cn(field, "font-mono")}
          />
          <span className="text-xs text-muted-foreground">
            «Последние N минут», через запятую, до {WORK_LIMITS.presets}. «От–до» доступно всегда.
          </span>
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Пояснение в форме запроса</span>
        <textarea
          rows={2}
          maxLength={WORK_LIMITS.note}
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
