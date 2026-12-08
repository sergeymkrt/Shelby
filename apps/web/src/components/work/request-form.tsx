"use client";

import { WORK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { requestWork } from "@/lib/work-actions";
import { control, EmployeePicker, Result, type WorkEmployee } from "./fields";
import { RichLine } from "@/components/content/rich-text";

const minutesLabel = (m: number) =>
  m % 60 === 0 ? `${m / 60} ч` : m > 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`;

/** Д6: запросить проделанную работу — сотрудник, период («последние N минут» или «от–до»), комментарий. */
export function RequestForm({
  employees,
  presets,
  defaultDue,
  note,
}: {
  employees: WorkEmployee[];
  presets: number[];
  /** «ГГГГ-ММ-ДДTЧЧ:ММ» по МСК — предлагаемый срок. */
  defaultDue: string;
  note: string;
}) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number | null>(presets[0] ?? null);
  const [range, setRange] = useState(presets.length === 0);
  const [periodFrom, setFrom] = useState("");
  const [periodTo, setTo] = useState("");
  const [dueAt, setDueAt] = useState(defaultDue);
  const [comment, setComment] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const r = await requestWork({
        subjectId,
        minutes: range ? null : minutes,
        periodFrom: range ? periodFrom : null,
        periodTo: range ? periodTo : null,
        dueAt,
        note: comment,
      });
      setResult(r);
      if (r.ok) {
        setSubjectId(null);
        setComment("");
        router.refresh();
      }
    });

  const chip = (active: boolean) =>
    cn(
      "h-8 rounded-md border px-3 text-sm",
      active ? "border-primary bg-primary/15 text-foreground" : "border-input bg-muted",
    );

  return (
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      <p className="m-0 text-sm text-muted-foreground">
        Сотрудник получит уведомление и ответит отчётом. Нет ответа или он отклонён — вам придёт уведомление;
        взыскание само не выдаётся.
        {note ? (
          <>
            {" "}
            <RichLine text={note} />
          </>
        ) : null}
      </p>
      <EmployeePicker label="Сотрудник" employees={employees} value={subjectId} onChange={setSubjectId} />
      <div className="grid gap-2">
        <span className="text-sm font-medium">Период</span>
        <div className="flex flex-wrap gap-1">
          {presets.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={!range && minutes === m}
              onClick={() => {
                setRange(false);
                setMinutes(m);
              }}
              className={chip(!range && minutes === m)}
            >
              Последние {minutesLabel(m)}
            </button>
          ))}
          <button type="button" aria-pressed={range} onClick={() => setRange(true)} className={chip(range)}>
            От–до
          </button>
        </div>
      </div>
      {range ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">С, МСК</span>
            <input
              type="datetime-local"
              value={periodFrom}
              onChange={(e) => setFrom(e.target.value)}
              className={control}
            />
          </label>
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">По, МСК</span>
            <input
              type="datetime-local"
              value={periodTo}
              onChange={(e) => setTo(e.target.value)}
              className={control}
            />
          </label>
        </div>
      ) : null}
      <label className="grid gap-1.5 sm:max-w-xs">
        <span className="text-sm font-medium">Ответить до, МСК</span>
        <input
          type="datetime-local"
          value={dueAt}
          onChange={(e) => setDueAt(e.target.value)}
          className={control}
        />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Комментарий (необязательно)</span>
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={WORK_LIMITS.note}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div>
        <Button type="button" onClick={submit} disabled={pending}>
          Запросить работу
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
