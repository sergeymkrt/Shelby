"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { DateTimeField } from "@/components/forms/date-time-field";

type Result = { ok: boolean; message: string };

/**
 * Своё отсутствие: отменить (ещё не началось), завершить досрочно (идёт), продлить (перерыв — сразу,
 * отпуск — запрос). Действия приходят привязанными к id с сервера.
 */
export function AbsenceOwnActions({
  cancel,
  end,
  extend,
  extendFrom,
  extendLabel,
  what = "отсутствие",
}: {
  cancel?: () => Promise<Result>;
  end?: () => Promise<Result>;
  extend?: (endsAt: string) => Promise<Result>;
  /** Текущее окончание «ГГГГ-ММ-ДДTЧЧ:ММ» по МСК — начальное значение поля продления. */
  extendFrom?: string;
  extendLabel?: string;
  /** Что отменяют — в вопросе подтверждения. */
  what?: string;
}) {
  const router = useRouter();
  const [result, setResult] = useState<Result | null>(null);
  const [until, setUntil] = useState(extendFrom ?? "");
  const [pending, start] = useTransition();
  if (!cancel && !end && !extend) return null;
  const run = async (fn: () => Promise<Result>, ask?: () => Promise<boolean>) => {
    if (ask && !(await ask())) return;
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) router.refresh();
    });
  };
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        {end ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => run(end, () => confirmAction("Завершить сейчас?", { action: "Завершить" }))}
          >
            Завершить досрочно
          </Button>
        ) : null}
        {cancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(cancel, () =>
                confirmAction(`Отменить ${what}?`, {
                  action: `Отменить ${what}`,
                  cancel: "Оставить",
                  danger: true,
                }),
              )
            }
          >
            Отменить
          </Button>
        ) : null}
        {extend ? (
          <span className="flex flex-wrap items-center gap-2">
            <DateTimeField
              value={until}
              onChange={(next) => setUntil(next)}
              className="h-8 rounded-md border border-input bg-card px-2 text-sm"
              label="Новое окончание, МСК"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() => run(() => extend(until))}
            >
              {extendLabel ?? "Продлить"}
            </Button>
          </span>
        ) : null}
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
        >
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
