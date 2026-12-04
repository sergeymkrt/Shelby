"use client";

import {
  type FormMediaAnswer,
  type FormQuestion,
  PUNISHMENT_EVIDENCE,
  PUNISHMENT_TEXT,
  type PunishmentRequestKind,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileField } from "@/components/forms/form-fill";
import { requestEvidenceUpload, submitPunishmentRequest } from "@/lib/punishment-actions";

const EVIDENCE_Q = {
  id: "evidence",
  title: "Доказательства",
  hint: "",
  required: false,
  showIf: null,
  type: "photo",
  maxFiles: PUNISHMENT_EVIDENCE.files,
  links: true,
  weight: null,
} satisfies FormQuestion;

const TEXT: Record<PunishmentRequestKind, { open: string; label: string; send: string }> = {
  workoff: { open: "Отработка", label: "Как отработали", send: "Отправить отработку" },
  appeal: { open: "Обжалование", label: "Почему взыскание неверно", send: "Отправить обжалование" },
};

/** В7: подать отработку или обжалование своего взыскания — текст и доказательства. */
export function RequestForm({
  punishmentId,
  kinds,
}: {
  punishmentId: number;
  kinds: PunishmentRequestKind[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState<PunishmentRequestKind | null>(null);
  const [body, setBody] = useState("");
  const [evidence, setEvidence] = useState<FormMediaAnswer>({ files: [], links: [] });
  const [uploading, setUploading] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  if (!kinds.length) return null;
  if (!open)
    return (
      <div className="flex flex-wrap gap-2">
        {kinds.map((k) => (
          <Button key={k} variant={k === "workoff" ? "default" : "secondary"} onClick={() => setOpen(k)}>
            {TEXT[k].open}
          </Button>
        ))}
        {result ? <p className="m-0 w-full text-sm text-success">{result.message}</p> : null}
      </div>
    );
  const t = TEXT[open];
  return (
    <div className="grid gap-3 rounded-lg border p-4">
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">{t.label}</span>
        <textarea
          rows={3}
          value={body}
          maxLength={PUNISHMENT_TEXT.request}
          onChange={(e) => setBody(e.target.value)}
          className="w-full resize-y rounded-md border border-input bg-card px-3 py-2 text-[15px]"
        />
      </label>
      <FileField
        q={EVIDENCE_Q}
        value={evidence}
        update={(fn) => setEvidence((v) => fn(v))}
        request={(file) => requestEvidenceUpload("photo", file)}
        invalid={false}
        onUploading={(d) => setUploading((n) => n + d)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || uploading > 0}
          onClick={() =>
            start(async () => {
              const r = await submitPunishmentRequest(punishmentId, open, body, evidence);
              setResult(r);
              if (r.ok) {
                setOpen(null);
                setBody("");
                setEvidence({ files: [], links: [] });
                router.refresh();
              }
            })
          }
        >
          {t.send}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(null)} disabled={pending}>
          Отмена
        </Button>
      </div>
      {result && !result.ok ? (
        <p role="alert" className="m-0 text-sm text-ems-foreground">
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
