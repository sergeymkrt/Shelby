"use client";

import { type FormMediaAnswer, minuteText, PSID_LIMITS, WEEKDAY_FULL } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useState, useTransition } from "react";
import {
  control,
  EMPTY_EVIDENCE,
  EmployeePicker,
  EvidenceField,
  mergeEvidence,
  Result,
  type WorkEmployee,
} from "@/components/work/fields";
import type { PsidActionResult } from "@/lib/psid-actions";

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<PsidActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<PsidActionResult>, after?: () => void) =>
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

export interface SlotValue {
  weekday: number;
  minute: number;
  faction: string;
  responsibleId: string;
  note: string;
}

/** Добавить или изменить проверку в графике (куратор PSID). */
export function PsidSlotForm({
  initial,
  factions,
  psid,
  save,
  remove,
  onDone,
}: {
  initial: SlotValue | null;
  factions: string[];
  psid: WorkEmployee[];
  save: (raw: unknown) => Promise<PsidActionResult>;
  remove?: () => Promise<PsidActionResult>;
  onDone?: () => void;
}) {
  const { result, pending, run } = useRun();
  const [weekday, setWeekday] = useState(String(initial?.weekday ?? 1));
  const [time, setTime] = useState(initial ? minuteText(initial.minute) : "18:00");
  const [faction, setFaction] = useState(initial?.faction ?? factions[0] ?? "");
  const [responsible, setResponsible] = useState<string | null>(initial?.responsibleId ?? null);
  const [note, setNote] = useState(initial?.note ?? "");
  const [sure, setSure] = useState(false);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">День недели</span>
          <select value={weekday} onChange={(e) => setWeekday(e.target.value)} className={control}>
            {WEEKDAY_FULL.slice(1).map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Время, МСК</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className={cn(control, "font-mono")}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Фракция</span>
          <select value={faction} onChange={(e) => setFaction(e.target.value)} className={control}>
            {factions.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      </div>
      <EmployeePicker
        label="Ответственный (PSID)"
        employees={psid}
        value={responsible}
        onChange={setResponsible}
      />
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Заметка</span>
        <input
          value={note}
          maxLength={PSID_LIMITS.slotNote}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Необязательно"
          className={control}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(() => save({ weekday, time, faction, responsibleId: responsible ?? "", note }), onDone)
          }
        >
          {initial ? "Сохранить" : "Добавить в график"}
        </Button>
        {remove ? (
          sure ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => run(remove, onDone)}
              >
                Да, убрать
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setSure(false)}
              >
                Не убирать
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setSure(true)}>
              Убрать из графика
            </Button>
          )
        ) : null}
        {onDone ? (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onDone}>
            Закрыть
          </Button>
        ) : null}
      </div>
      <Result result={result} />
    </div>
  );
}

/** Строка графика с кнопкой «Изменить»: форма раскрывается под строкой. */
export function PsidSlotEdit({
  children,
  ...props
}: Omit<Parameters<typeof PsidSlotForm>[0], "onDone"> & { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {children}
        {!open ? (
          <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => setOpen(true)}>
            Изменить
          </Button>
        ) : null}
      </div>
      {open ? <PsidSlotForm {...props} onDone={() => setOpen(false)} /> : null}
    </div>
  );
}

/** Добавить проверку: раскрывающаяся форма. */
export function PsidSlotAdd(
  props: Omit<Parameters<typeof PsidSlotForm>[0], "onDone" | "initial" | "remove">,
) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <div>
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          Добавить проверку
        </Button>
      </div>
    );
  return (
    <div className="rounded-lg border bg-muted p-4">
      <PsidSlotForm {...props} initial={null} onDone={() => setOpen(false)} />
    </div>
  );
}

/** Результат раза: «Проведена» / «Не проведена», участники, доказательства, комментарий. */
export function PsidResultForm({
  employees,
  submit,
}: {
  employees: WorkEmployee[];
  submit: (raw: unknown) => Promise<PsidActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [participants, setParticipants] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [videos, setVideos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [uploading, setUploading] = useState(0);
  if (!open)
    return (
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Отметить результат
      </Button>
    );
  const send = (conducted: boolean) =>
    run(() => submit({ conducted, participants, comment, evidence: mergeEvidence(photos, videos) }));
  const name = (id: string) => employees.find((e) => e.discordId === id)?.name ?? id;
  return (
    <div className="grid gap-3 rounded-lg border bg-muted p-4">
      <div className="grid gap-2">
        <EmployeePicker
          label={`Участники (${participants.length}/${PSID_LIMITS.participants})`}
          employees={employees.filter((e) => !participants.includes(e.discordId))}
          value={null}
          onChange={(id) => {
            if (id && participants.length < PSID_LIMITS.participants) setParticipants((l) => [...l, id]);
          }}
        />
        {participants.length ? (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {participants.map((id) => (
              <li
                key={id}
                className="flex items-center gap-1 rounded-md border border-primary/60 bg-primary/10 px-2 py-0.5 text-sm"
              >
                {name(id)}
                <button
                  type="button"
                  aria-label={`Убрать ${name(id)}`}
                  onClick={() => setParticipants((l) => l.filter((x) => x !== id))}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <EvidenceField
        photos={photos}
        videos={videos}
        setPhotos={(fn) => setPhotos((v) => fn(v))}
        setVideos={(fn) => setVideos((v) => fn(v))}
        onUploading={(d) => setUploading((n) => n + d)}
      />
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Комментарий</span>
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={PSID_LIMITS.comment}
          placeholder="При «Не проведена» — обязательно"
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending || uploading > 0} onClick={() => send(true)}>
          Проведена
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending || uploading > 0}
          onClick={() => send(false)}
        >
          Не проведена
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Закрыть
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
