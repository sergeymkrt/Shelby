"use client";

import { DOC_FILES, DOC_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { UploadIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import {
  addDocVersion,
  createDoc,
  type DocResult,
  requestDocUpload,
  type UploadedDocFile,
} from "@/lib/doc-actions";
import { putFile } from "@/lib/put-file";
import { dropOver, useFileDrop } from "@/lib/use-file-drop";

export const docField =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground placeholder:text-muted-foreground";

const sizeOf = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`;

/** Выбор файла: сразу грузится в бакет, наружу отдаётся загруженный файл. */
function FilePicker({
  value,
  onChange,
}: {
  value: UploadedDocFile | null;
  onChange: (f: UploadedDocFile | null) => void;
}) {
  const id = useId();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File) {
    setError(null);
    onChange(null);
    setProgress(0);
    try {
      const ticket = await requestDocUpload({ type: file.type, size: file.size });
      if (!ticket.ok) throw new Error(ticket.message);
      await putFile(ticket.url, file, ticket.contentType, setProgress);
      onChange({ key: ticket.key, name: file.name, type: file.type, size: file.size });
    } catch (e) {
      setError(e instanceof Error && e.message !== "network" ? e.message : "Не удалось загрузить файл.");
    } finally {
      setProgress(null);
    }
  }

  const { zone, over } = useFileDrop((files) => files[0] && void pick(files[0]), progress !== null);

  return (
    <div {...zone} className={cn("grid gap-1.5", over && dropOver)}>
      <span className="text-sm font-medium">Файл</span>
      <label
        htmlFor={id}
        className="flex min-h-16 cursor-pointer flex-wrap items-center gap-3 rounded-md border border-dashed bg-muted px-4 py-3 text-sm hover:border-primary/60"
      >
        <UploadIcon aria-hidden className="size-5 text-primary" />
        {value ? (
          <span>
            {value.name} <span className="text-muted-foreground">· {sizeOf(value.size)}</span>
          </span>
        ) : progress !== null ? (
          <span>Загрузка… {Math.round(progress * 100)}%</span>
        ) : (
          <span className="text-muted-foreground">
            {DOC_FILES.label}. Можно перетащить сюда или вставить через Ctrl+V
          </span>
        )}
        <input
          id={id}
          type="file"
          accept={DOC_FILES.accept}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
            e.target.value = "";
          }}
        />
      </label>
      {error ? <span className="text-sm text-destructive">{error}</span> : null}
    </div>
  );
}

function Message({ r }: { r: DocResult | null }) {
  if (!r) return null;
  return (
    <p role="status" className={cn("m-0 text-sm", r.ok ? "text-foreground" : "text-destructive")}>
      {r.message}
    </p>
  );
}

/** «+ Загрузить»: название, категория, описание и файл — черновик; публикация на странице документа. */
export function NewDoc({ categories }: { categories: string[] }) {
  const router = useRouter();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<UploadedDocFile | null>(null);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<DocResult | null>(null);
  if (!open)
    return (
      <Button onClick={() => setOpen(true)}>
        <UploadIcon />
        Загрузить документ
      </Button>
    );
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file) return setResult({ ok: false, message: "Выберите файл." });
        const data = new FormData(e.currentTarget);
        start(async () => {
          const r = await createDoc(
            {
              title: data.get("title"),
              description: data.get("description"),
              category: data.get("category"),
            },
            file,
          );
          setResult(r);
          if (r.ok && r.id) router.push(`/ems/documents/${r.id}`);
        });
      }}
    >
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Название</span>
        <input name="title" required maxLength={DOC_LIMITS.title} className={docField} />
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Категория</span>
        <input
          name="category"
          maxLength={DOC_LIMITS.category}
          list={listId}
          placeholder="Приказ, протокол…"
          className={docField}
        />
        <datalist id={listId}>
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="grid content-start gap-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Описание</span>
        <textarea
          name="description"
          maxLength={DOC_LIMITS.description}
          rows={3}
          className={cn(docField, "h-auto py-2")}
        />
      </label>
      <div className="sm:col-span-2">
        <FilePicker value={file} onChange={setFile} />
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending || !file}>
          Сохранить черновик
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Отмена
        </Button>
        <Message r={result} />
      </div>
    </form>
  );
}

/** Новая редакция файла: прежние остаются в истории. */
export function NewVersion({ id }: { id: number }) {
  const router = useRouter();
  const [file, setFile] = useState<UploadedDocFile | null>(null);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<DocResult | null>(null);
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file) return;
        start(async () => {
          const r = await addDocVersion(id, file, note);
          setResult(r);
          if (r.ok) {
            setFile(null);
            setNote("");
            router.refresh();
          }
        });
      }}
    >
      <FilePicker value={file} onChange={setFile} />
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={DOC_LIMITS.note}
        placeholder="Что изменилось (необязательно)"
        aria-label="Что изменилось"
        className={docField}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending || !file}>
          Загрузить новую версию
        </Button>
        <Message r={result} />
      </div>
    </form>
  );
}
