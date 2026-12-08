"use client";

import {
  ABSENCE_KIND_TITLE,
  ABSENCE_KINDS,
  ABSENCE_LIMITS,
  type AbsenceKind,
  absenceDays,
  daysText,
  BREAK_MAX_MINUTES,
  type FormMediaAnswer,
  type FormQuestion,
  isLongBreak,
  parseMskLocal,
  toMskLocal,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileField } from "@/components/forms/form-fill";
import { createAbsence } from "@/lib/absence-actions";
import { requestEvidenceUpload } from "@/lib/punishment-actions";
import { RichLine } from "@/components/content/rich-text";

const control =
  "h-9 w-full rounded-md border border-input bg-card px-3 text-[15px] text-foreground placeholder:text-muted-foreground";

const SCREEN_Q = {
  id: "screen",
  title: "Скриншот планшета",
  hint: "",
  required: true,
  showIf: null,
  type: "photo",
  maxFiles: 5,
  links: false,
  weight: null,
} satisfies FormQuestion;

const minutesLabel = (m: number) =>
  m % 60 === 0 ? `${m / 60} ч` : m > 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`;

/**
 * В8: подать перерыв (начало + длительность из готовых вариантов или «от–до»; меньше часа — скриншот
 * планшета, действует сразу, от часа — доказательства работы и одобрение HAD) или IC/OOC-отпуск (причина, начало, конец — на рассмотрение). Время — МСК.
 */
export function AbsenceForm({
  presets,
  note,
  highStaff,
  initialKind = "break",
}: {
  presets: number[];
  note: string;
  highStaff: boolean;
  /** Вид из ссылки («Подать заявление»). */
  initialKind?: AbsenceKind;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<AbsenceKind>(initialKind);
  const [startsAt, setStartsAt] = useState(() => toMskLocal(new Date()));
  const [endsAt, setEndsAt] = useState("");
  const [minutes, setMinutes] = useState<number | null>(presets[0] ?? null);
  const [range, setRange] = useState(presets.length === 0);
  const [reason, setReason] = useState("");
  const [files, setFiles] = useState<FormMediaAnswer>({ files: [], links: [] });
  const [uploading, setUploading] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const isBreak = kind === "break";
  const from = parseMskLocal(startsAt);
  const to = parseMskLocal(endsAt);
  const days = !isBreak && from && to ? absenceDays({ startsAt: from, endsAt: to }) : 0;
  const breakEnd = !isBreak || !from ? null : range ? to : new Date(from.getTime() + (minutes ?? 0) * 60_000);
  const long = !!from && !!breakEnd && isLongBreak({ kind, startsAt: from, endsAt: breakEnd });
  const submit = () =>
    start(async () => {
      const r = await createAbsence({
        kind,
        startsAt,
        endsAt: isBreak && !range ? null : endsAt,
        minutes: isBreak && !range ? minutes : null,
        reason,
        files: files.files,
      });
      setResult(r);
      if (r.ok) {
        setReason("");
        setEndsAt("");
        setFiles({ files: [], links: [] });
        setStartsAt(toMskLocal(new Date()));
        router.refresh();
      }
    });

  return (
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      <div role="tablist" aria-label="Вид" className="flex flex-wrap gap-1">
        {ABSENCE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={k === kind}
            onClick={() => {
              setKind(k);
              setResult(null);
            }}
            className={cn(
              "h-8 rounded-full px-3 text-sm",
              k === kind
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-secondary-foreground hover:bg-ink-700",
            )}
          >
            {ABSENCE_KIND_TITLE[k]}
          </button>
        ))}
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        {isBreak
          ? long
            ? `Перерыв от часа начнётся после одобрения HAD, не дольше ${BREAK_MAX_MINUTES / 60} часов.`
            : "Перерыв короче часа начинается сразу после отправки; HAD может его отклонить."
          : highStaff
            ? "Отпуск старшего состава одобряет сначала куратор отдела, потом CD/DCD."
            : "Отпуск начнётся после одобрения HAD."}
        {note ? (
          <>
            {" "}
            <RichLine text={note} />
          </>
        ) : null}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Начало, МСК</span>
          <input
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            className={control}
          />
        </label>
        {!isBreak || range ? (
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">Окончание, МСК</span>
            <input
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className={control}
            />
          </label>
        ) : null}
      </div>

      {days > 0 ? (
        <p aria-live="polite" className="m-0 text-sm text-muted-foreground">
          Отпуск на <span className="font-medium text-foreground">{daysText(days)}</span>
        </p>
      ) : null}

      {isBreak ? (
        <div className="grid gap-2">
          <span className="text-sm font-medium">Длительность</span>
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
                className={cn(
                  "h-8 rounded-md border px-3 text-sm",
                  !range && minutes === m
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-input bg-muted",
                )}
              >
                {minutesLabel(m)}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={range}
              onClick={() => setRange(true)}
              className={cn(
                "h-8 rounded-md border px-3 text-sm",
                range ? "border-primary bg-primary/15 text-foreground" : "border-input bg-muted",
              )}
            >
              От–до
            </button>
          </div>
        </div>
      ) : null}

      <label className="grid gap-1.5">
        <span className="text-sm font-medium">{isBreak ? "Комментарий (необязательно)" : "Причина"}</span>
        <textarea
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={ABSENCE_LIMITS.reason}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>

      {isBreak ? (
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">
            {long ? "Доказательства работы" : "Скриншот игрового планшета"}
          </span>
          <FileField
            q={SCREEN_Q}
            value={files}
            update={(fn) => setFiles((v) => fn(v))}
            request={(file) => requestEvidenceUpload("photo", file)}
            invalid={false}
            onUploading={(d) => setUploading((n) => n + d)}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submit} disabled={pending || uploading > 0}>
          {isBreak && !long ? "Начать перерыв" : "Отправить заявку"}
        </Button>
        {uploading > 0 ? <span className="text-sm text-muted-foreground">Загружаются файлы…</span> : null}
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
