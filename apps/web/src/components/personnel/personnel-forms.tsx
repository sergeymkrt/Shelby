"use client";

import { EMS_DEPARTMENTS, EMS_POSITION_TITLE, EMS_POSITIONS, STAFF_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { control, EmployeePicker, Result, type WorkEmployee } from "@/components/work/fields";
import type { PersonnelActionResult } from "@/lib/personnel-actions";

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<PersonnelActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<PersonnelActionResult>, after?: () => void) =>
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

/** Исполнение одобренного перевода: ссылка на кадровый аудит и заметка. */
export function ExecuteTransferForm({
  submit,
}: {
  submit: (raw: unknown) => Promise<PersonnelActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [auditLink, setAuditLink] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <Field label="Кадровый аудит">
          <input
            value={auditLink}
            onChange={(e) => setAuditLink(e.target.value)}
            placeholder="https://discord.com/channels/…"
            className={control}
          />
        </Field>
        <Field label="Заметка">
          <input
            value={note}
            maxLength={STAFF_LIMITS.note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Необязательно"
            className={control}
          />
        </Field>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => run(() => submit({ auditLink, note }))}
        >
          Исполнено
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Назначение или снятие должности (§7.3). */
export function AppointmentForm({
  employees,
  submit,
}: {
  employees: WorkEmployee[];
  submit: (raw: unknown) => Promise<PersonnelActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [kind, setKind] = useState<"appoint" | "remove">("appoint");
  const [userId, setUserId] = useState<string | null>(null);
  const [department, setDepartment] = useState("");
  const [position, setPosition] = useState("");
  const [auditLink, setAuditLink] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="grid gap-3">
      <div role="radiogroup" aria-label="Действие" className="flex flex-wrap gap-2">
        {(
          [
            ["appoint", "Назначить"],
            ["remove", "Снять"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={kind === v}
            onClick={() => setKind(v)}
            className={
              kind === v
                ? "rounded-full border border-primary bg-glow px-3 py-1 text-sm"
                : "rounded-full border px-3 py-1 text-sm text-muted-foreground hover:text-foreground"
            }
          >
            {label}
          </button>
        ))}
      </div>
      <EmployeePicker label="Сотрудник" employees={employees} value={userId} onChange={setUserId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Отдел">
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={control}>
            <option value="">Выберите</option>
            {EMS_DEPARTMENTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </Field>
        <Field label="Должность">
          <select value={position} onChange={(e) => setPosition(e.target.value)} className={control}>
            <option value="">Выберите</option>
            {EMS_POSITIONS.map((p) => (
              <option key={p} value={p}>
                {EMS_POSITION_TITLE[p]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Кадровый аудит">
          <input
            value={auditLink}
            onChange={(e) => setAuditLink(e.target.value)}
            placeholder="https://discord.com/channels/…"
            className={control}
          />
        </Field>
        <Field label="Заметка">
          <input
            value={note}
            maxLength={STAFF_LIMITS.note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Необязательно"
            className={control}
          />
        </Field>
      </div>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => submit({ kind, userId: userId ?? "", department, position, auditLink, note }),
              () => {
                setUserId(null);
                setAuditLink("");
                setNote("");
              },
            )
          }
        >
          {kind === "appoint" ? "Записать назначение" : "Записать снятие"}
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Открыть вакансию: отдел (из тех, где можно), должность, описание. */
export function VacancyForm({
  options,
  submit,
}: {
  /** Отделы и должности, вакансии на которые человек открывает. */
  options: { department: string; titles: string[] }[];
  submit: (raw: unknown) => Promise<PersonnelActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [department, setDepartment] = useState(options.length === 1 ? options[0]!.department : "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const titles = options.find((x) => x.department === department)?.titles ?? [];
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
        <Field label="Отдел">
          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setTitle("");
            }}
            className={control}
          >
            <option value="">Выберите</option>
            {options.map((x) => (
              <option key={x.department}>{x.department}</option>
            ))}
          </select>
        </Field>
        <Field label="Должность">
          <select
            value={title}
            disabled={!department}
            onChange={(e) => setTitle(e.target.value)}
            className={control}
          >
            <option value="">{department ? "Выберите" : "Сначала отдел"}</option>
            {titles.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Описание">
        <textarea
          value={description}
          maxLength={STAFF_LIMITS.vacancyDescription}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          placeholder="Обязанности и требования — необязательно"
          className={`${control} h-auto py-2`}
        />
      </Field>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => submit({ department, title, description }),
              () => {
                setTitle("");
                setDescription("");
              },
            )
          }
        >
          Открыть вакансию
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

export function CloseVacancyButton({ close }: { close: () => Promise<PersonnelActionResult> }) {
  const { result, pending, run } = useRun();
  return (
    <span className="grid justify-items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={async () => {
          if (
            await confirmAction("Закрыть вакансию? Заявления на неё больше не примут.", { action: "Закрыть" })
          )
            run(close);
        }}
      >
        Закрыть вакансию
      </Button>
      {result && !result.ok ? <Result result={result} /> : null}
    </span>
  );
}
