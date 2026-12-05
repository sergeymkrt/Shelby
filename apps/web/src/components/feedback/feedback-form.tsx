"use client";

import { FEEDBACK_KIND_TITLE, FEEDBACK_KINDS, FEEDBACK_LIMITS, type FeedbackKind } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { ImagePlusIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { requestFeedbackUpload, submitFeedback } from "@/lib/feedback-actions";
import { putFile } from "@/lib/put-file";

const field =
  "w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

interface Shot {
  key: string;
  name: string;
  preview: string;
}

/**
 * Замечание о сайте: вид, страница (подставлена, можно поправить), текст и до 3 скриншотов — файлом или
 * вставкой из буфера (Ctrl+V в тексте). `onSent` — после отправки (закрыть окно).
 */
export function FeedbackForm({ page: initialPage, onSent }: { page: string; onSent?: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [page, setPage] = useState(initialPage);
  const [text, setText] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [uploading, setUploading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    if (shots.length >= FEEDBACK_LIMITS.files) {
      setError(`Скриншотов — не больше ${FEEDBACK_LIMITS.files}.`);
      return;
    }
    setError(null);
    const ticket = await requestFeedbackUpload({ type: file.type, size: file.size });
    if (!ticket.ok) {
      setError(ticket.message);
      return;
    }
    setUploading(0);
    try {
      await putFile(ticket.url, file, ticket.contentType, setUploading);
      setShots((s) => [
        ...s,
        { key: ticket.key, name: file.name || "скриншот", preview: URL.createObjectURL(file) },
      ]);
    } catch {
      setError("Скриншот не загрузился. Попробуйте ещё раз.");
    } finally {
      setUploading(null);
    }
  }

  function send() {
    setError(null);
    startTransition(async () => {
      const res = await submitFeedback({ kind, page, text, files: shots.map((s) => s.key) });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setSent(res.id);
      setText("");
      setShots([]);
    });
  }

  if (sent !== null)
    return (
      <div className="grid gap-3">
        <p className="m-0 text-sm">
          Спасибо! Замечание <strong>№{sent}</strong> отправлено. Когда его разберут, придёт уведомление.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => setSent(null)}>
            Отправить ещё
          </Button>
          <Button type="button" variant="ghost" size="sm" asChild>
            <Link href={`/help#f${sent}`} onClick={onSent}>
              Мои замечания
            </Link>
          </Button>
        </div>
      </div>
    );

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-2 text-sm font-medium">Что это</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {FEEDBACK_KINDS.map((k) => (
            <label
              key={k}
              className={cn(
                "grid cursor-pointer gap-0.5 rounded-lg border px-3 py-2",
                kind === k ? "border-primary/60 bg-accent" : "hover:border-primary/40",
              )}
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="accent-primary"
                />
                {FEEDBACK_KIND_TITLE[k].title}
              </span>
              <span className="text-xs text-muted-foreground">{FEEDBACK_KIND_TITLE[k].hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Страница</span>
        <input
          value={page}
          onChange={(e) => setPage(e.target.value)}
          maxLength={FEEDBACK_LIMITS.page}
          placeholder="Адрес страницы, например /ems/home"
          className={cn(field, "h-9 font-mono placeholder:font-sans")}
        />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Что случилось</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
            if (file) {
              e.preventDefault();
              void upload(file);
            }
          }}
          rows={6}
          maxLength={FEEDBACK_LIMITS.text}
          required
          placeholder={
            "Что сделали → что ожидали → что получилось.\nСкриншот можно вставить сюда через Ctrl+V."
          }
          className={cn(field, "py-2")}
        />
        <span className="text-xs text-muted-foreground">
          Под каким образом смотрели (роль, отдел, ранг) — тоже напишите, если важно.
        </span>
      </label>

      <div className="grid gap-2">
        <span className="text-sm font-medium">Скриншоты</span>
        {shots.length ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {shots.map((s) => (
              <li key={s.key} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- локальный предпросмотр blob: */}
                <img src={s.preview} alt={s.name} className="h-20 w-32 rounded-md border object-cover" />
                <button
                  type="button"
                  aria-label={`Убрать ${s.name}`}
                  onClick={() => setShots((all) => all.filter((x) => x.key !== s.key))}
                  className="absolute top-1 right-1 grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-background/90 text-foreground"
                >
                  <XIcon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {shots.length < FEEDBACK_LIMITS.files ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={uploading !== null}
              onClick={() => fileInput.current?.click()}
            >
              <ImagePlusIcon strokeWidth={1.75} />
              {uploading !== null ? `Загрузка ${Math.round(uploading * 100)}%` : "Прикрепить"}
            </Button>
            <span className="text-xs text-muted-foreground">
              JPEG, PNG или WebP, до {FEEDBACK_LIMITS.files} штук.
            </span>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />
          </div>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="m-0 text-sm text-ems-foreground">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending || uploading !== null} className="justify-self-start">
        {pending ? "Отправляем…" : "Отправить"}
      </Button>
    </form>
  );
}
