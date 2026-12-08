"use client";

import { WORK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createBriefing } from "@/lib/work-actions";
import { control, EmployeePicker, Result, type WorkEmployee } from "./fields";

const EMPTY = { title: "", heldAt: "", periodFrom: "", periodTo: "", dueAt: "", note: "" };

function Time({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input
        type="datetime-local"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={control}
      />
    </label>
  );
}

/** Д6: новый брифинг — тема, время, участники; с отчётом — с кого, за какой период и до какого времени. */
export function BriefingCreate({ employees }: { employees: WorkEmployee[] }) {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [participants, setParticipants] = useState<string[]>([]);
  const [withReport, setWithReport] = useState(false);
  /** С кого отчёт не нужен: по умолчанию — со всех участников. */
  const [skip, setSkip] = useState<string[]>([]);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (key: keyof typeof EMPTY) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  const submit = () =>
    start(async () => {
      const reporters = participants.filter((id) => !skip.includes(id));
      const r = await createBriefing({ ...form, participants, withReport, reporters });
      setResult(r);
      if (r.ok) {
        setForm(EMPTY);
        setParticipants([]);
        setWithReport(false);
        setSkip([]);
        router.refresh();
      }
    });

  return (
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Тема</span>
          <input
            value={form.title}
            onChange={(e) => set("title")(e.target.value)}
            maxLength={WORK_LIMITS.title}
            className={control}
          />
        </label>
        <Time label="Время брифинга, МСК" value={form.heldAt} onChange={set("heldAt")} />
      </div>
      <EmployeePicker
        label="Добавить участника"
        employees={employees.filter((e) => !participants.includes(e.discordId))}
        value={null}
        onChange={(id) => id && setParticipants((v) => [...v, id])}
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={withReport} onChange={(e) => setWithReport(e.target.checked)} />
        Нужен отчёт
      </label>
      {participants.length ? (
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">
            {withReport ? "Участники: отметьте, с кого отчёт" : "Участники"}
          </span>
          <ul className="m-0 grid list-none divide-y rounded-md border p-0">
            {participants.map((id) => {
              const name = employees.find((e) => e.discordId === id)?.name ?? id;
              return (
                <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  {withReport ? (
                    <input
                      type="checkbox"
                      aria-label={`Отчёт: ${name}`}
                      checked={!skip.includes(id)}
                      onChange={(e) =>
                        setSkip((v) => (e.target.checked ? v.filter((x) => x !== id) : [...v, id]))
                      }
                    />
                  ) : null}
                  {name}
                  <button
                    type="button"
                    aria-label={`Убрать: ${name}`}
                    onClick={() => {
                      setParticipants((v) => v.filter((x) => x !== id));
                      setSkip((v) => v.filter((x) => x !== id));
                    }}
                    className="ml-auto text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {withReport ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Time label="Отчёт за период с, МСК" value={form.periodFrom} onChange={set("periodFrom")} />
          <Time label="По, МСК" value={form.periodTo} onChange={set("periodTo")} />
          <Time label="Сдать до, МСК" value={form.dueAt} onChange={set("dueAt")} />
        </div>
      ) : null}
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Комментарий (необязательно)</span>
        <textarea
          rows={2}
          value={form.note}
          onChange={(e) => set("note")(e.target.value)}
          maxLength={WORK_LIMITS.briefingNote}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div>
        <Button type="button" onClick={submit} disabled={pending}>
          Создать брифинг
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
