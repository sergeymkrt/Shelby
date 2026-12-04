"use client";

import { type FormMediaAnswer, WORK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, EMPTY_EVIDENCE, EvidenceField, mergeEvidence, Result } from "./fields";

type Answer = (raw: unknown) => Promise<{ ok: boolean; message: string }>;

/** Ответ на запрос проделанной работы: что сделано за период и доказательства. answer привязан к запросу. */
export function AnswerForm({ answer }: { answer: Answer }) {
  const router = useRouter();
  const [work, setWork] = useState("");
  const [photos, setPhotos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [videos, setVideos] = useState<FormMediaAnswer>(EMPTY_EVIDENCE);
  const [uploading, setUploading] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const r = await answer({ work, evidence: mergeEvidence(photos, videos) });
      setResult(r);
      if (r.ok) router.refresh();
    });

  return (
    <div className="grid gap-4">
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
