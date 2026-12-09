"use client";

import { cn } from "@shelby/ui/utils";
import { useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, h) => pad(h));

function split(value: string): { date: string; hour: string; minute: string } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  return m ? { date: m[1]!, hour: m[2]!, minute: m[3]! } : { date: "", hour: "", minute: "" };
}

/**
 * Дата и время (МСК, «ГГГГ-ММ-ДДTЧЧ:ММ») вместо datetime-local: дата — календарь браузера, часы и минуты —
 * списки. В выборе времени datetime-local при прокрутке проскакивают значения (№130). Пока дата или время
 * не выбраны полностью — значение пустое.
 */
export function DateTimeField({
  value,
  onChange,
  className,
  minuteStep = 1,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Классы каждого поля (высота, рамка). */
  className?: string;
  /** Шаг минут в списке; уже выбранное значение не по шагу остаётся в списке. */
  minuteStep?: number;
  /** Подпись для чтения с экрана, если поле не внутри <label>. */
  label?: string;
}) {
  const [parts, setParts] = useState(() => split(value));
  const [seen, setSeen] = useState(value);
  // Значение сменили снаружи (сброс формы, конец по началу) — показать его.
  if (value !== seen) {
    setSeen(value);
    const next = split(value);
    if (value || parts.date) setParts(next);
  }
  const update = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch };
    if (next.date && !next.hour) next.hour = "00";
    if (next.date && !next.minute) next.minute = "00";
    setParts(next);
    const out = next.date ? `${next.date}T${next.hour}:${next.minute}` : "";
    setSeen(out);
    onChange(out);
  };
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => pad(i * minuteStep));
  if (parts.minute && !minutes.includes(parts.minute)) {
    minutes.push(parts.minute);
    minutes.sort();
  }

  return (
    <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <input
        type="date"
        aria-label={label ? `${label}: дата` : "Дата"}
        value={parts.date}
        onChange={(e) => update({ date: e.target.value })}
        className={cn(className, "w-auto min-w-0 font-mono")}
      />
      <select
        aria-label={label ? `${label}: часы` : "Часы"}
        value={parts.hour}
        onChange={(e) => update({ hour: e.target.value })}
        className={cn(className, "w-auto font-mono")}
      >
        {parts.hour ? null : <option value="">чч</option>}
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span aria-hidden className="font-mono text-muted-foreground">
        :
      </span>
      <select
        aria-label={label ? `${label}: минуты` : "Минуты"}
        value={parts.minute}
        onChange={(e) => update({ minute: e.target.value })}
        className={cn(className, "w-auto font-mono")}
      >
        {parts.minute ? null : <option value="">мм</option>}
        {minutes.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </span>
  );
}
