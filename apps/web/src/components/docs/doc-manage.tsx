"use client";

import { DOC_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type DocResult, deleteDoc, publishDoc, saveDocMeta } from "@/lib/doc-actions";
import { docField } from "./doc-upload";

function Message({ r }: { r: DocResult | null }) {
  if (!r) return null;
  return (
    <p role="status" className={cn("m-0 text-sm", r.ok ? "text-foreground" : "text-destructive")}>
      {r.message}
    </p>
  );
}

/** Название, категория и описание документа: правит автор. */
export function DocMetaForm({
  id,
  title,
  category,
  description,
}: {
  id: number;
  title: string;
  category: string;
  description: string;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<DocResult | null>(null);
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () =>
          setResult(
            await saveDocMeta(id, {
              title: data.get("title"),
              category: data.get("category"),
              description: data.get("description"),
            }),
          ),
        );
      }}
    >
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Название</span>
        <input name="title" defaultValue={title} required maxLength={DOC_LIMITS.title} className={docField} />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Категория</span>
        <input name="category" defaultValue={category} maxLength={DOC_LIMITS.category} className={docField} />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Описание</span>
        <textarea
          name="description"
          defaultValue={description}
          rows={3}
          maxLength={DOC_LIMITS.description}
          className={cn(docField, "h-auto py-2")}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          Сохранить
        </Button>
        <Message r={result} />
      </div>
    </form>
  );
}

/** Опубликовать (черновик → реестр) и удалить. */
export function DocStatusActions({
  id,
  draft,
  publish,
  remove,
}: {
  id: number;
  draft: boolean;
  publish: boolean;
  remove: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<DocResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {draft && publish ? (
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await publishDoc(id);
                setResult(r);
                if (r.ok) router.refresh();
              })
            }
          >
            Опубликовать
          </Button>
        ) : null}
        {remove && !confirming ? (
          <Button variant="ghost" className="text-destructive" onClick={() => setConfirming(true)}>
            Удалить
          </Button>
        ) : null}
        {confirming ? (
          <>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteDoc(id);
                  setResult(r);
                  if (r.ok) router.push("/ems/documents");
                })
              }
            >
              {draft ? "Удалить черновик и файлы" : "Удалить из реестра"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Отмена
            </Button>
          </>
        ) : null}
      </div>
      <Message r={result} />
    </div>
  );
}
