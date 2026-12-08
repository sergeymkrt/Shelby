"use client";

import { DOC_LIMITS, TEMPLATE_LIMITS, templateFields, type TemplateItem } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { DownloadIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useUnsavedGuard } from "@/components/confirm";
import { createDoc, requestDocUpload } from "@/lib/doc-actions";
import { putFile } from "@/lib/put-file";
import { docField } from "./doc-upload";
import { drawSheet, loadImage, sheetImageUrl } from "./template-canvas";

/** Заполнить шаблон: поля слева, лист справа. Готовый лист сохраняют картинкой или черновиком документа. */
export function TemplateFill({ templateTitle, items }: { templateTitle: string; items: TemplateItem[] }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const fields = templateFields(items);
  const [title, setTitle] = useState(templateTitle);
  const [text, setText] = useState<Record<string, string>>({});
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  const [pictures, setPictures] = useState<Map<string, HTMLImageElement> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Что уже сохранено картинкой или черновиком: об этом при уходе не спрашиваем.
  const [saved, setSaved] = useState<unknown>(null);
  const [savedImages, setSavedImages] = useState<unknown>(null);
  const done = saved === text && savedImages === images;
  const markSaved = () => {
    setSaved(text);
    setSavedImages(images);
  };
  useUnsavedGuard(
    !done && (Object.values(text).some(Boolean) || Object.keys(images).length > 0),
    "Уйти без сохранения? Заполненные поля пропадут.",
  );

  useEffect(() => {
    let live = true;
    const keys = [...new Set(items.flatMap((i) => (i.type === "image" ? [i.key] : [])))];
    Promise.all([
      document.fonts.ready,
      ...keys.map(async (k) => [k, await loadImage(sheetImageUrl(k))] as const),
    ])
      .then(([, ...list]) => live && setPictures(new Map(list)))
      .catch(() => live && setError("Картинки шаблона не загрузились: обновите страницу."));
    return () => {
      live = false;
    };
  }, [items]);

  useEffect(() => {
    if (canvas.current && pictures) drawSheet(canvas.current, items, pictures, { text, images }, true);
  }, [items, pictures, text, images]);

  async function pickImage(id: string, file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      setImages((x) => ({ ...x, [id]: img }));
      setError(null);
    } catch {
      URL.revokeObjectURL(url);
      setError("Это не картинка.");
    }
  }

  /** Готовый лист без обводки пустых полей; null — не заполнено обязательное. */
  async function sheet(): Promise<Blob | null> {
    const empty = fields.find((f) => f.required && !(f.kind === "image" ? images[f.id] : text[f.id]?.trim()));
    if (empty || !pictures) {
      setError(empty ? `Заполните поле «${empty.label}».` : "Лист ещё загружается.");
      return null;
    }
    setError(null);
    const out = document.createElement("canvas");
    drawSheet(out, items, pictures, { text, images }, false);
    return new Promise((resolve) => out.toBlob(resolve, "image/png"));
  }

  async function download() {
    const blob = await sheet();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.trim() || templateTitle}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    markSaved();
  }

  async function save() {
    setBusy(true);
    try {
      const blob = await sheet();
      if (!blob) return;
      const file = new File([blob], `${title.trim() || templateTitle}.png`, { type: "image/png" });
      const ticket = await requestDocUpload({ type: file.type, size: file.size });
      if (!ticket.ok) return setError(ticket.message);
      await putFile(ticket.url, file, ticket.contentType, () => {});
      const r = await createDoc(
        { title, description: "", category: "" },
        { key: ticket.key, name: file.name, type: file.type, size: file.size },
      );
      if (!r.ok) return setError(r.message);
      markSaved();
      router.push(`/ems/documents/${r.id}`);
    } catch {
      setError("Не удалось сохранить документ: попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <form
        className="grid gap-4 rounded-xl border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void download();
        }}
      >
        <label className="grid gap-1.5 text-sm font-medium">
          Название
          <input
            value={title}
            required
            maxLength={DOC_LIMITS.title}
            onChange={(e) => setTitle(e.target.value)}
            className={docField}
          />
        </label>
        {fields.map((f) => {
          const set = (v: string) => setText((x) => ({ ...x, [f.id]: v }));
          const value = text[f.id] ?? "";
          return (
            <label key={f.id} className="grid gap-1.5 text-sm font-medium">
              <span>
                {f.label}
                {f.required ? <span className="text-primary"> *</span> : null}
              </span>
              {f.kind === "image" ? (
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void pickImage(f.id, e.target.files?.[0])}
                  className="text-sm"
                />
              ) : f.kind === "long" ? (
                <textarea
                  value={value}
                  rows={4}
                  maxLength={TEMPLATE_LIMITS.value}
                  onChange={(e) => set(e.target.value)}
                  className={cn(docField, "h-auto py-2")}
                />
              ) : (
                <input
                  type={f.kind === "date" ? "date" : "text"}
                  value={value}
                  maxLength={TEMPLATE_LIMITS.value}
                  onChange={(e) => set(e.target.value)}
                  className={docField}
                />
              )}
            </label>
          );
        })}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!pictures}>
            <DownloadIcon />
            Сохранить картинку
          </Button>
          <Button type="button" variant="secondary" disabled={busy || !pictures} onClick={() => void save()}>
            {busy ? "Сохраняем…" : "В черновики документов"}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </form>
      <canvas
        ref={canvas}
        aria-label="Как выглядит документ"
        className="aspect-[210/297] w-full rounded-md border bg-[#fff] lg:sticky lg:top-20"
      />
    </div>
  );
}
