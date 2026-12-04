"use client";

import { type FormMediaAnswer, toMskLocal, WORK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { submitBriefing } from "@/lib/work-actions";
import {
  control,
  EMPTY_EVIDENCE,
  EmployeePicker,
  EvidenceField,
  mergeEvidence,
  Result,
  type WorkEmployee,
} from "./fields";

/** В2: отчёт после брифинга — организатор из списка, период (МСК), выполненная работа, доказательства. */
export function BriefingForm({ employees }: { employees: WorkEmployee[] }) {
  const router = useRouter();
  const [organizerId, setOrganizerId] = useState<string | null>(null);
  const [periodFrom, setFrom] = useState("");
  const [periodTo, setTo] = useState(() => toMskLocal(new Date()));
  const [work, setWork] = useState("");
  const [photos, setPhotos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [videos, setVideos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [uploading, setUploading] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const r = await submitBriefing({
        organizerId,
        periodFrom,
        periodTo,
        work,
        evidence: mergeEvidence(photos, videos),
      });
      setResult(r);
      if (r.ok) {
        setOrganizerId(null);
        setFrom("");
        setTo(toMskLocal(new Date()));
        setWork("");
        setPhotos(EMPTY_EVIDENCE);
        setVideos(EMPTY_EVIDENCE);
        router.refresh();
      }
    });

  return (
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      <EmployeePicker
        label="Организатор брифинга"
        employees={employees}
        value={organizerId}
        onChange={setOrganizerId}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Начало работы, МСК</span>
          <input
            type="datetime-local"
            value={periodFrom}
            onChange={(e) => setFrom(e.target.value)}
            className={control}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Конец, МСК</span>
          <input
            type="datetime-local"
            value={periodTo}
            onChange={(e) => setTo(e.target.value)}
            className={control}
          />
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Выполненная работа</span>
        <textarea
          rows={3}
          value={work}
          onChange={(e) => setWork(e.target.value)}
          maxLength={WORK_LIMITS.work}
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
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submit} disabled={pending || uploading > 0}>
          Отправить отчёт
        </Button>
        {uploading > 0 ? <span className="text-sm text-muted-foreground">Загружаются файлы…</span> : null}
      </div>
      <Result result={result} />
    </div>
  );
}
