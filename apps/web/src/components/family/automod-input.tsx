"use client";

import {
  AUTOMOD_SPECS,
  type AutomodFilter,
  LADDER_ACTION_LABELS,
  LADDER_ACTIONS,
  LADDER_AFTER,
  LADDER_AFTER_LABELS,
  MAX_LADDER_STEPS,
} from "@shelby/core";
import { Button } from "@shelby/ui/button";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";

export interface ChipOption {
  id: string;
  label: string;
}

/** Несколько значений из списка: чипы и выбор «Добавить…». */
export function ChipsSelect({
  value,
  onChange,
  options,
  placeholder,
  empty = "Не заданы.",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  options: ChipOption[];
  placeholder: string;
  empty?: string;
}) {
  const byId = new Map(options.map((o) => [o.id, o.label]));
  return (
    <div className="grid gap-2">
      {value.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {value.map((id) => (
            <li
              key={id}
              className="inline-flex items-center gap-1.5 rounded-full border bg-muted py-1 pr-1 pl-3 text-sm"
            >
              {byId.get(id) ?? `Удалён (${id})`}
              <button
                type="button"
                aria-label={`Убрать ${byId.get(id) ?? id}`}
                onClick={() => onChange(value.filter((v) => v !== id))}
                className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <span className="text-sm text-muted-foreground">{empty}</span>
      )}
      <select
        value=""
        onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        className={control}
      >
        <option value="">{placeholder}</option>
        {options
          .filter((o) => !value.includes(o.id))
          .map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
      </select>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-primary"
      />
      {label}
    </label>
  );
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

/** Карточка фильтра автомодерации: включение, параметры, действия, исключения. */
export function AutomodInput({
  filter,
  value,
  onChange,
  roles,
  channels,
}: {
  filter: AutomodFilter;
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  roles: ChipOption[];
  channels: ChipOption[];
}) {
  const spec = AUTOMOD_SPECS[filter];
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  const enabled = value.enabled === true;
  return (
    <div className="grid gap-4">
      <Toggle
        checked={enabled}
        onChange={(v) => set("enabled", v)}
        label={enabled ? "Фильтр включён" : "Фильтр выключен"}
      />
      <details open={enabled} className="grid gap-4">
        <summary className="cursor-pointer text-sm text-muted-foreground">Настройка</summary>
        <div className="mt-3 grid gap-4">
          {spec.params.map((p) => (
            <label key={p.key} className="grid gap-1">
              <span className="text-sm text-muted-foreground">{p.label}</span>
              {p.kind === "number" ? (
                <input
                  type="number"
                  min={p.min}
                  max={p.max}
                  value={str(value[p.key])}
                  onChange={(e) => set(p.key, e.target.value === "" ? "" : Number(e.target.value))}
                  className={`${control} max-w-40 font-mono`}
                />
              ) : p.kind === "list" ? (
                <textarea
                  rows={3}
                  value={list(value[p.key]).join("\n")}
                  onChange={(e) => set(p.key, e.target.value.split(/[\n,]+/))}
                  className="w-full rounded-md border border-input bg-muted px-3 py-2 font-mono text-sm text-foreground"
                />
              ) : p.kind === "channels" ? (
                <ChipsSelect
                  value={list(value[p.key])}
                  onChange={(v) => set(p.key, v)}
                  options={channels}
                  placeholder="Добавить канал…"
                />
              ) : null}
              {p.hint ? <span className="text-xs text-muted-foreground">{p.hint}</span> : null}
            </label>
          ))}
          <fieldset className="grid gap-2 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">При нарушении</legend>
            <Toggle
              checked={value.delete === true}
              onChange={(v) => set("delete", v)}
              label="Удалить сообщение"
            />
            <Toggle checked={value.dm === true} onChange={(v) => set("dm", v)} label="Предупредить в ЛС" />
            <Toggle
              checked={value.strike === true}
              onChange={(v) => set("strike", v)}
              label="Предупреждение по ступеням наказаний (может быть выговор)"
            />
            <Toggle
              checked={value.alert === true}
              onChange={(v) => set("alert", v)}
              label="Сообщить руководству"
            />
            <Toggle checked={value.log === true} onChange={(v) => set("log", v)} label="Запись в журнал" />
            <label className="grid gap-1">
              <span className="text-sm text-muted-foreground">Тайм-аут, минут (0 — без)</span>
              <input
                type="number"
                min={0}
                value={str(value.timeout_minutes)}
                onChange={(e) => set("timeout_minutes", e.target.value === "" ? "" : Number(e.target.value))}
                className={`${control} max-w-40 font-mono`}
              />
            </label>
          </fieldset>
          <div className="grid gap-1">
            <span className="text-sm text-muted-foreground">Роли-исключения</span>
            <ChipsSelect
              value={list(value.exempt_roles)}
              onChange={(v) => set("exempt_roles", v)}
              options={roles}
              placeholder="Добавить роль…"
              empty="Нет."
            />
          </div>
          <div className="grid gap-1">
            <span className="text-sm text-muted-foreground">Каналы-исключения</span>
            <ChipsSelect
              value={list(value.exempt_channels)}
              onChange={(v) => set("exempt_channels", v)}
              options={channels}
              placeholder="Добавить канал…"
              empty="Нет."
            />
          </div>
        </div>
      </details>
    </div>
  );
}

interface StepValue {
  action: string;
  minutes?: number | string;
  duration?: string;
}

/** Ступени наказаний: добавить, удалить, переставить; что после последней; срок предупреждений. */
export function LadderInput({
  value,
  onChange,
}: {
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
}) {
  const steps = (Array.isArray(value.steps) ? value.steps : []) as StepValue[];
  const setSteps = (next: StepValue[]) => onChange({ ...value, steps: next });
  const setStep = (i: number, patch: Partial<StepValue>) =>
    setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) => {
    const next = [...steps];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    setSteps(next);
  };
  return (
    <div className="grid gap-4">
      {steps.length ? (
        <ol className="m-0 grid list-none gap-2 p-0">
          {steps.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2">
              <span className="w-16 text-sm text-muted-foreground">Ступень {i + 1}</span>
              <select
                value={s.action}
                onChange={(e) => setStep(i, { action: e.target.value })}
                aria-label={`Действие ступени ${i + 1}`}
                className={`${control} max-w-56`}
              >
                {LADDER_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {LADDER_ACTION_LABELS[a]}
                  </option>
                ))}
              </select>
              {s.action === "timeout" ? (
                <label className="flex items-center gap-1 text-sm">
                  <input
                    type="number"
                    min={1}
                    value={str(s.minutes ?? 60)}
                    onChange={(e) =>
                      setStep(i, { minutes: e.target.value === "" ? "" : Number(e.target.value) })
                    }
                    className={`${control} w-24 font-mono`}
                  />
                  мин.
                </label>
              ) : null}
              {s.action === "warning" ? (
                <input
                  value={s.duration ?? ""}
                  placeholder="Срок: 7 д, 2 н; пусто — бессрочно"
                  onChange={(e) => setStep(i, { duration: e.target.value })}
                  aria-label={`Срок выговора ступени ${i + 1}`}
                  className={`${control} max-w-64`}
                />
              ) : null}
              <span className="ml-auto flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  aria-label="Выше"
                >
                  <ArrowUpIcon className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={i === steps.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label="Ниже"
                >
                  <ArrowDownIcon className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setSteps(steps.filter((_, j) => j !== i))}
                  aria-label={`Удалить ступень ${i + 1}`}
                >
                  <XIcon className="size-4" />
                </Button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <span className="text-sm text-muted-foreground">Ступеней нет: предупреждения только копятся.</span>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={steps.length >= MAX_LADDER_STEPS}
          onClick={() => setSteps([...steps, { action: "timeout", minutes: 60 }])}
        >
          Добавить ступень
        </Button>
      </div>
      <label className="grid gap-1">
        <span className="text-sm text-muted-foreground">После последней ступени</span>
        <select
          value={str(value.after)}
          onChange={(e) => onChange({ ...value, after: e.target.value })}
          className={`${control} max-w-xl`}
        >
          {LADDER_AFTER.map((a) => (
            <option key={a} value={a}>
              {LADDER_AFTER_LABELS[a]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        <span className="text-sm text-muted-foreground">
          Предупреждение сгорает через, дней (0 — никогда)
        </span>
        <input
          type="number"
          min={0}
          max={365}
          value={str(value.expire_days)}
          onChange={(e) =>
            onChange({ ...value, expire_days: e.target.value === "" ? "" : Number(e.target.value) })
          }
          className={`${control} max-w-40 font-mono`}
        />
      </label>
    </div>
  );
}
