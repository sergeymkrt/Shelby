"use client";

import {
  CALENDAR_LIMITS,
  CALENDAR_REMINDER_TITLE,
  CALENDAR_REMINDERS,
  CALENDAR_SCOPE_TITLE,
  type CalendarScope,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, Result } from "@/components/work/fields";
import type { CalendarActionResult } from "@/lib/calendar-actions";
import { DateTimeField } from "@/components/forms/date-time-field";

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<CalendarActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<CalendarActionResult>, after?: (r: CalendarActionResult) => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.(r);
        router.refresh();
      }
    });
  return { result, pending, run, router };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

export interface ScopeOption {
  scope: CalendarScope;
  department: string | null;
  publish: boolean;
}

const optionValue = (o: { scope: string; department: string | null }) =>
  o.scope === "department" ? `department:${o.department}` : o.scope;
const optionLabel = (o: ScopeOption) =>
  o.scope === "department" ? `Отдел ${o.department}` : CALENDAR_SCOPE_TITLE[o.scope];

export interface EventFormValue {
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  scope: CalendarScope;
  department: string | null;
  repeatWeekly: boolean;
  repeatUntil: string;
}

/**
 * Событие: название, начало и конец (МСК), кому видно, повтор каждую неделю, место, описание. Если в
 * выбранной видимости публиковать без согласования нельзя — так и написано у кнопки.
 */
export function EventForm({
  options,
  initial,
  submit,
  openAfterCreate,
}: {
  options: ScopeOption[];
  initial?: EventFormValue;
  submit: (raw: unknown) => Promise<CalendarActionResult>;
  openAfterCreate?: boolean;
}) {
  const { result, pending, run, router } = useRun();
  const [v, setV] = useState<EventFormValue>(
    initial ?? {
      title: "",
      description: "",
      location: "",
      startsAt: "",
      endsAt: "",
      scope: "personal",
      department: null,
      repeatWeekly: false,
      repeatUntil: "",
    },
  );
  const set = <K extends keyof EventFormValue>(k: K, value: EventFormValue[K]) =>
    setV((x) => ({ ...x, [k]: value }));
  const current = options.find((o) => optionValue(o) === optionValue(v));
  // Время конца по умолчанию — через час после начала.
  const onStart = (s: string) =>
    setV((x) => {
      if (x.endsAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return { ...x, startsAt: s };
      const t = new Date(`${s}:00Z`).getTime() + 3_600_000;
      return { ...x, startsAt: s, endsAt: new Date(t).toISOString().slice(0, 16) };
    });
  return (
    <div className="grid gap-3">
      <Field label="Название">
        <input
          value={v.title}
          maxLength={CALENDAR_LIMITS.title}
          onChange={(e) => set("title", e.target.value)}
          className={control}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Начало, МСК">
          <DateTimeField
            value={v.startsAt}
            onChange={(next) => onStart(next)}
            className={control}
            minuteStep={5}
          />
        </Field>
        <Field label="Конец, МСК">
          <DateTimeField
            value={v.endsAt}
            onChange={(next) => set("endsAt", next)}
            className={control}
            minuteStep={5}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Кому видно">
          <select
            value={optionValue(v)}
            onChange={(e) => {
              const o = options.find((x) => optionValue(x) === e.target.value);
              if (o) setV((x) => ({ ...x, scope: o.scope, department: o.department }));
            }}
            className={control}
          >
            {current ? null : <option value={optionValue(v)}>Выберите</option>}
            {options.map((o) => (
              <option key={optionValue(o)} value={optionValue(o)}>
                {optionLabel(o)}
                {o.publish ? "" : " — на согласование"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Место">
          <input
            value={v.location}
            maxLength={CALENDAR_LIMITS.location}
            onChange={(e) => set("location", e.target.value)}
            placeholder="Необязательно"
            className={control}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={v.repeatWeekly}
            onChange={(e) => set("repeatWeekly", e.target.checked)}
          />
          Повторять каждую неделю
        </label>
        {v.repeatWeekly ? (
          <label className="flex items-center gap-2 text-sm">
            до
            <input
              type="date"
              value={v.repeatUntil}
              onChange={(e) => set("repeatUntil", e.target.value)}
              className={`${control} w-auto`}
            />
            <span className="text-xs text-muted-foreground">пусто — без конца</span>
          </label>
        ) : null}
      </div>
      <Field label="Описание">
        <textarea
          value={v.description}
          maxLength={CALENDAR_LIMITS.description}
          onChange={(e) => set("description", e.target.value)}
          rows={3}
          placeholder="Необязательно"
          className={`${control} h-auto py-2`}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => submit(v),
              (r) => {
                if (initial) return;
                if (openAfterCreate && r.ok && r.id) router.push(`/calendar/${r.id}`);
                else
                  setV((x) => ({ ...x, title: "", description: "", location: "", startsAt: "", endsAt: "" }));
              },
            )
          }
        >
          {initial
            ? "Сохранить"
            : current && !current.publish
              ? "Отправить на согласование"
              : "Добавить событие"}
        </Button>
        {current && !current.publish ? (
          <span className="text-xs text-muted-foreground">Согласует HighStaff отдела или руководство.</span>
        ) : null}
      </div>
      <Result result={result} />
    </div>
  );
}

export function RsvpButton({
  going,
  submit,
}: {
  going: boolean;
  submit: (going: boolean) => Promise<CalendarActionResult>;
}) {
  const { result, pending, run } = useRun();
  return (
    <span className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        size="sm"
        variant={going ? "outline" : "default"}
        disabled={pending}
        onClick={() => run(() => submit(!going))}
      >
        {going ? "Не пойду" : "Пойду"}
      </Button>
      {going ? <span className="text-sm text-success">Вы идёте</span> : null}
      {result && !result.ok ? <Result result={result} /> : null}
    </span>
  );
}

export function ReminderForm({
  initial,
  submit,
}: {
  initial: number[];
  submit: (minutes: number[]) => Promise<CalendarActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [chosen, setChosen] = useState<number[]>(initial);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {CALENDAR_REMINDERS.map((m) => (
          <label key={m} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={chosen.includes(m)}
              onChange={(e) => setChosen((c) => (e.target.checked ? [...c, m] : c.filter((x) => x !== m)))}
            />
            {CALENDAR_REMINDER_TITLE[m]}
          </label>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => submit(chosen))}
        >
          Сохранить
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

export function DecisionForm({ submit }: { submit: (raw: unknown) => Promise<CalendarActionResult> }) {
  const { result, pending, run } = useRun();
  const [comment, setComment] = useState("");
  return (
    <div className="grid gap-2">
      <input
        value={comment}
        maxLength={CALENDAR_LIMITS.comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Комментарий — обязателен при отказе"
        aria-label="Комментарий"
        className={control}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => run(() => submit({ approve: true, comment }))}
        >
          Согласовать
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => submit({ approve: false, comment }))}
        >
          Отклонить
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

export function CancelEventButton({ cancel }: { cancel: () => Promise<CalendarActionResult> }) {
  const { result, pending, run } = useRun();
  const [sure, setSure] = useState(false);
  return (
    <span className="flex flex-wrap items-center gap-2">
      {sure ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={pending}
            onClick={() => run(cancel)}
          >
            Да, отменить событие
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setSure(false)}>
            Нет
          </Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="ghost" onClick={() => setSure(true)}>
          Отменить событие
        </Button>
      )}
      <Result result={result} />
    </span>
  );
}
