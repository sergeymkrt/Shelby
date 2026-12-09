"use client";

import {
  type FormMediaAnswer,
  HOSPITAL_WORK,
  HOSPITAL_WORK_TITLE,
  type HospitalWork,
  WORK_LIMITS,
  WORK_TYPE_TITLE,
  WORK_TYPES,
  type WorkType,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, EMPTY_EVIDENCE, EvidenceField, mergeEvidence, Result } from "./fields";

type Answer = (raw: unknown) => Promise<{ ok: boolean; message: string }>;

/**
 * Ответ на запрос проделанной работы: что сделано за период и доказательства. answer привязан к запросу.
 * После брифинга (№119) — ещё вид работы: ПМП или больница (справки, таблетки, вакцины).
 */
export function AnswerForm({ answer, briefing = false }: { answer: Answer; briefing?: boolean }) {
  const router = useRouter();
  const [work, setWork] = useState("");
  const [type, setType] = useState<WorkType | null>(null);
  const [items, setItems] = useState<HospitalWork[]>([]);
  const [photos, setPhotos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [videos, setVideos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [uploading, setUploading] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const r = await answer({
        work,
        evidence: mergeEvidence(photos, videos),
        ...(briefing ? { workType: { type, items } } : {}),
      });
      setResult(r);
      if (r.ok) router.refresh();
    });

  return (
    <div className="grid gap-4">
      {briefing ? (
        <fieldset className="m-0 grid gap-2 border-0 p-0">
          <legend className="text-sm font-medium">Вид работы</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {WORK_TYPES.map((t) => (
              <label key={t} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="work-type"
                  checked={type === t}
                  onChange={() => setType(t)}
                  className="size-4 shrink-0 accent-[var(--color-primary)]"
                />
                {WORK_TYPE_TITLE[t]}
              </label>
            ))}
          </div>
          {type === "hospital" ? (
            <div className="flex flex-wrap gap-4 text-sm">
              {HOSPITAL_WORK.map((h) => (
                <label key={h} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={items.includes(h)}
                    className="size-4 shrink-0 accent-[var(--color-primary)]"
                    onChange={() => setItems((v) => (v.includes(h) ? v.filter((x) => x !== h) : [...v, h]))}
                  />
                  {HOSPITAL_WORK_TITLE[h]}
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
      ) : null}
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Проделанная работа</span>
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
          Отправить ответ
        </Button>
        {uploading > 0 ? <span className="text-sm text-muted-foreground">Загружаются файлы…</span> : null}
      </div>
      <Result result={result} />
    </div>
  );
}
