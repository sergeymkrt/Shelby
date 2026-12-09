"use client";

import {
  DUTY_HOSPITAL_TITLE,
  DUTY_HOSPITALS,
  DUTY_KIND_TITLE,
  DUTY_LIMITS,
  type DutyHospital,
  type DutyKind,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { control, Result } from "@/components/work/fields";
import type { DutyActionResult } from "@/lib/duty-actions";

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<DutyActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<DutyActionResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { result, pending, run };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Сколько идёт: «1:05:09», обновляется каждую секунду. */
function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <span className="font-mono text-3xl font-semibold tabular-nums">
      {Math.floor(s / 3600)}:{pad(Math.floor(s / 60) % 60)}:{pad(s % 60)}
    </span>
  );
}

/** Моя смена: начать (больница и тип) или — идёт — таймер и «Завершить». */
export function DutyPanel({
  open,
  kinds,
  start,
  end,
}: {
  open: { title: string; startedAt: number; startedText: string } | null;
  /** Какие дежурства можно начать: интерну ПМП закрыто. */
  kinds: readonly DutyKind[];
  start: (raw: unknown) => Promise<DutyActionResult>;
  end: () => Promise<DutyActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [hospital, setHospital] = useState<DutyHospital>("elsh");
  const [kind, setKind] = useState<DutyKind>("hospital");
  if (open)
    return (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div className="grid gap-1">
            <span className="text-sm text-muted-foreground">
              {open.title} · с {open.startedText} МСК
            </span>
            <Timer since={open.startedAt} />
          </div>
          <Button type="button" disabled={pending} onClick={() => run(end)}>
            Завершить дежурство
          </Button>
        </div>
        <Result result={result} />
      </div>
    );
  const pill = (active: boolean) =>
    cn(
      "inline-flex h-9 items-center rounded-full px-4 text-sm",
      active
        ? "bg-primary text-primary-foreground"
        : "bg-secondary text-secondary-foreground hover:bg-ink-700",
    );
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Тип</span>
        <div role="radiogroup" aria-label="Тип" className="flex flex-wrap gap-2">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={pill(kind === k)}
            >
              {DUTY_KIND_TITLE[k]}
            </button>
          ))}
        </div>
      </div>
      {kind === "hospital" ? (
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">Больница</span>
          <div role="radiogroup" aria-label="Больница" className="flex flex-wrap gap-2">
            {DUTY_HOSPITALS.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={hospital === h}
                onClick={() => setHospital(h)}
                className={pill(hospital === h)}
              >
                {DUTY_HOSPITAL_TITLE[h]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div>
        <Button type="button" disabled={pending} onClick={() => run(() => start({ hospital, kind }))}>
          Начать дежурство
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Исправить время дежурства (HAD, HighStaff отдела): начало, конец МСК, причина. */
export function DutyFixForm({
  startedAt,
  endedAt,
  submit,
}: {
  startedAt: string;
  endedAt: string;
  submit: (raw: unknown) => Promise<DutyActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(startedAt);
  const [to, setTo] = useState(endedAt);
  const [reason, setReason] = useState("");
  if (!open)
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Исправить
      </Button>
    );
  return (
    <div className="grid gap-3 rounded-lg border bg-muted p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Начало, МСК</span>
          <input
            type="datetime-local"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={cn(control, "font-mono")}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Конец, МСК</span>
          <input
            type="datetime-local"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={cn(control, "font-mono")}
          />
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Причина</span>
        <input
          value={reason}
          maxLength={DUTY_LIMITS.reason}
          onChange={(e) => setReason(e.target.value)}
          className={control}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => submit({ startedAt: from, endedAt: to, reason }),
              () => setOpen(false),
            )
          }
        >
          Сохранить
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Закрыть
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Снять сотрудника с идущего дежурства (№117): причина обязательна. */
export function DutyStopButton({
  name,
  submit,
}: {
  name: string;
  submit: (raw: unknown) => Promise<DutyActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open)
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        onClick={() => setOpen(true)}
      >
        Снять
      </Button>
    );
  return (
    <div className="grid basis-full gap-2 rounded-lg border bg-background p-2">
      <label className="grid gap-1">
        <span className="text-xs font-medium">Причина снятия {name}</span>
        <input
          value={reason}
          autoFocus
          maxLength={DUTY_LIMITS.reason}
          onChange={(e) => setReason(e.target.value)}
          className={control}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={pending || !reason.trim()}
          onClick={() =>
            run(
              () => submit({ reason }),
              () => setOpen(false),
            )
          }
        >
          Снять с дежурства
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Отмена
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
