"use client";

import { EXAM_LIMITS, type FormMediaAnswer } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, EMPTY_EVIDENCE, EvidenceField, mergeEvidence, Result } from "@/components/work/fields";
import type { ExamActionResult } from "@/lib/exam-actions";
import { DateTimeField } from "@/components/forms/date-time-field";

type Act = () => Promise<ExamActionResult>;
type Raw = (raw: unknown) => Promise<ExamActionResult>;

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<ExamActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ExamActionResult>, after?: () => void) =>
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

/** Взять в работу, снять с себя или (старший) снять чужого экзаменатора. */
export function ExamTakeButtons({ take, release, force }: { take?: Act; release?: Act; force?: Act }) {
  const { result, pending, run } = useRun();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {take ? (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(take)}>
            Взять в работу
          </Button>
        ) : null}
        {release ? (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(release)}>
            Снять с себя
          </Button>
        ) : null}
        {force ? (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(force)}>
            Снять экзаменатора
          </Button>
        ) : null}
      </div>
      <Result result={result} />
    </div>
  );
}

export interface VoiceOption {
  channelId: string;
  name: string;
  parentName: string | null;
}

/** Назначить или перенести: дата и время МСК и голосовой канал сервера EMS. */
export function ExamScheduleForm({
  schedule,
  voices,
  initial,
}: {
  schedule: Raw;
  voices: VoiceOption[];
  initial?: { scheduledAt: string; channelId: string };
}) {
  const { result, pending, run } = useRun();
  const [at, setAt] = useState(initial?.scheduledAt ?? "");
  const [channelId, setChannelId] = useState(initial?.channelId ?? "");
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Дата и время, МСК</span>
          <DateTimeField value={at} onChange={(next) => setAt(next)} className={control} minuteStep={5} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Голосовой канал</span>
          <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={control}>
            <option value="">— выберите —</option>
            {voices.map((v) => (
              <option key={v.channelId} value={v.channelId}>
                {v.parentName ? `${v.parentName} / ` : ""}
                {v.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!voices.length ? (
        <p className="m-0 text-sm text-muted-foreground">
          Голосовых каналов нет: их добавляет техадминистратор в разделе «Discord».
        </p>
      ) : null}
      <div>
        <Button
          type="button"
          size="sm"
          disabled={pending || !at || !channelId}
          onClick={() => run(() => schedule({ scheduledAt: at, channelId }))}
        >
          {initial ? "Перенести" : "Назначить"}
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Результат: «Сдан» / «Не сдан» (у лекции — «Был» / «Не был»), комментарий и доказательства. */
export function ExamResultForm({ submit, lecture }: { submit: Raw; lecture: boolean }) {
  const { result, pending, run } = useRun();
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [videos, setVideos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [uploading, setUploading] = useState(0);
  const send = (passed: boolean) =>
    run(() => submit({ passed, comment, evidence: mergeEvidence(photos, videos) }));
  return (
    <div className="grid gap-3">
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Комментарий</span>
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={EXAM_LIMITS.comment}
          placeholder={lecture ? "Необязательно" : "При «Не сдан» — обязательно"}
          className={cn(control, "h-auto resize-y py-2")}
        />
      </label>
      <EvidenceField
        photos={photos}
        videos={videos}
        setPhotos={(fn) => setPhotos((v) => fn(v))}
        setVideos={(fn) => setVideos((v) => fn(v))}
        onUploading={(d) => setUploading((n) => n + d)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending || uploading > 0} onClick={() => send(true)}>
          {lecture ? "Был" : "Сдан"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending || uploading > 0}
          onClick={() => send(false)}
        >
          {lecture ? "Не был" : "Не сдан"}
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Отменить запись (сотрудник или экзаменатор), с необязательной причиной. */
export function ExamCancelButton({ cancel }: { cancel: Raw }) {
  const { result, pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  if (!open)
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Отменить запись
      </Button>
    );
  return (
    <div className="grid gap-2">
      <input
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={EXAM_LIMITS.comment}
        placeholder="Причина (необязательно)"
        aria-label="Причина отмены"
        className={control}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => run(() => cancel(comment))}
        >
          Отменить
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Не отменять
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
