"use client";

import { splitStaticIds, WORK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createBriefing, updateBriefing } from "@/lib/work-actions";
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

export interface BriefingEdit {
  id: number;
  form: typeof EMPTY;
  organizer: { id: string; name: string };
  organizers: { id: string; name: string }[];
  participants: { id: string; name: string }[];
  withReport: boolean;
  /** Участники, с которых отчёт не нужен. */
  skip: string[];
}

/** Добавить участников списком Static ID (№100). */
function StaticList({ employees, onAdd }: { employees: WorkEmployee[]; onAdd: (ids: string[]) => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const add = () => {
    const ids = splitStaticIds(text);
    const found = employees.filter((e) => e.staticId && ids.includes(e.staticId));
    const missing = ids.filter((id) => !found.some((e) => e.staticId === id));
    onAdd(found.map((e) => e.discordId));
    setText(missing.join("\n"));
    setNote(`Найдено: ${found.length}.${missing.length ? ` Не найдены: ${missing.join(", ")}.` : ""}`);
  };
  return (
    <details>
      <summary className="cursor-pointer text-sm text-muted-foreground">Добавить списком Static ID</summary>
      <div className="mt-2 grid gap-2">
        <textarea
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Static ID участников"
          placeholder="Каждый с новой строки или через запятую"
          className={cn(control, "h-auto resize-y py-2 font-mono")}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={add} disabled={!text.trim()}>
            Добавить
          </Button>
          <span role="status" className="text-sm text-muted-foreground">
            {note}
          </span>
        </div>
      </div>
    </details>
  );
}

/** Д6: брифинг, новый или правка (edit) — тема, время, участники; с отчётом — с кого, за какой период и до какого времени. */
export function BriefingCreate({
  employees: staff,
  edit,
  onDone,
}: {
  employees: WorkEmployee[];
  edit?: BriefingEdit;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState(edit?.form ?? EMPTY);
  const [organizerId, setOrganizerId] = useState(edit?.organizer.id ?? "");
  // Организатор участником не бывает.
  const employees = staff.filter((e) => e.discordId !== organizerId);
  const [participants, setParticipants] = useState<string[]>(edit?.participants.map((p) => p.id) ?? []);
  const [withReport, setWithReport] = useState(edit?.withReport ?? false);
  /** С кого отчёт не нужен: по умолчанию — со всех участников. */
  const [skip, setSkip] = useState<string[]>(edit?.skip ?? []);
  const isLeader = (id: string) => !!staff.find((e) => e.discordId === id)?.leader;
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (key: keyof typeof EMPTY) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  const submit = () =>
    start(async () => {
      const reporters = participants.filter((id) => !skip.includes(id) && !isLeader(id));
      const raw = { ...form, participants, withReport, reporters };
      const r = edit ? await updateBriefing(edit.id, { ...raw, organizerId }) : await createBriefing(raw);
      setResult(r);
      if (r.ok && edit) {
        router.refresh();
        onDone?.();
      } else if (r.ok) {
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
      {edit ? (
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Ответственный</span>
          <select
            value={organizerId}
            onChange={(e) => {
              setOrganizerId(e.target.value);
              setParticipants((v) => v.filter((x) => x !== e.target.value));
            }}
            className={control}
          >
            {[edit.organizer, ...edit.organizers.filter((o) => o.id !== edit.organizer.id)].map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <EmployeePicker
        label="Добавить участника"
        employees={employees.filter((e) => !participants.includes(e.discordId))}
        value={null}
        onChange={(id) => id && setParticipants((v) => [...v, id])}
      />
      <StaticList
        employees={employees}
        onAdd={(ids) => setParticipants((v) => [...new Set([...v, ...ids])])}
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={withReport} onChange={(e) => setWithReport(e.target.checked)} />
        Нужен отчёт
      </label>
      {participants.length ? (
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">
            {withReport ? "Участники: отметьте, с кого отчёт" : "Участники"} · {participants.length}
          </span>
          <ul className="m-0 grid max-h-80 list-none divide-y overflow-auto rounded-md border p-0">
            {participants.map((id) => {
              const name =
                employees.find((e) => e.discordId === id)?.name ??
                edit?.participants.find((p) => p.id === id)?.name ??
                id;
              return (
                <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  {withReport && !isLeader(id) ? (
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
                  {withReport && isLeader(id) ? (
                    <span className="text-xs text-muted-foreground">руководство, без отчёта</span>
                  ) : null}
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
          {edit ? "Сохранить" : "Создать брифинг"}
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Кнопка «Изменить» на карточке брифинга: раскрывает форму. */
export function BriefingEditToggle({ employees, edit }: { employees: WorkEmployee[]; edit: BriefingEdit }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-3">
      <div>
        <Button type="button" variant="secondary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Не менять" : "Изменить"}
        </Button>
      </div>
      {open ? <BriefingCreate employees={employees} edit={edit} onDone={() => setOpen(false)} /> : null}
    </div>
  );
}
