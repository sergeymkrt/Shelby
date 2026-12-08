"use client";

import { KB_LIMITS, KB_SECTION_TITLE, KB_SECTIONS, type KbSection } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import {
  BoldIcon,
  Heading2Icon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  PlayCircleIcon,
  XIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useRef, useState, useTransition } from "react";
import { type KbArticleDraft, deleteKbArticle, saveKbArticle } from "@/lib/kb-actions";
import { mediaUrl } from "@/lib/media-url";
import { dropOver, useFileDrop } from "@/lib/use-file-drop";
import { ImageCropDialog, KB_IMAGE_TYPES } from "./image-crop-dialog";
import { KbBody } from "./kb-body";

const field =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground placeholder:text-muted-foreground";
const label = "text-sm font-medium";

async function uploadImage(file: File): Promise<string> {
  const body = new FormData();
  body.set("file", file);
  const res = await fetch("/api/media", { method: "POST", body }).catch(() => null);
  if (!res) throw new Error("Не удалось загрузить: нет связи с сайтом.");
  const data = (await res.json().catch(() => ({}))) as { key?: string; message?: string };
  if (!res.ok || !data.key) throw new Error(data.message ?? "Не удалось загрузить картинку.");
  return data.key;
}

function ToolButton({
  label: title,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button type="button" size="icon" variant="ghost" title={title} aria-label={title} onClick={onClick}>
      {children}
    </Button>
  );
}

export interface KbEditorProps {
  id: number | null;
  version: number;
  initial: KbArticleDraft;
  /** Разделы, которые человек правит; остальные показаны, но не переключаются. */
  editable: KbSection[];
  /** Категории по разделам. */
  categories: Partial<Record<KbSection, string[]>>;
  titles: { id: number; title: string }[];
}

/** Редактор статьи: поля, разделы, обложка, текст с панелью разметки и предпросмотром, связанные статьи. */
export function KbEditor({ id, version, initial, editable, categories, titles }: KbEditorProps) {
  const router = useRouter();
  const area = useRef<HTMLTextAreaElement>(null);
  const [d, setD] = useState<KbArticleDraft>(initial);
  const [preview, setPreview] = useState(false);
  const [picked, setPicked] = useState<{ file: File; url: string; target: "body" | "cover" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Категории разделов, куда попадёт статья; выбранная, которой там нет, не сохраняется.
  const options = [
    ...new Set(KB_SECTIONS.filter((s) => d.sections.includes(s)).flatMap((s) => categories[s] ?? [])),
  ];
  const category = options.includes(d.category) ? d.category : "";
  const set = (patch: Partial<KbArticleDraft>) => setD((x) => ({ ...x, ...patch }));

  /** Вставить в текст: вокруг выделения (before/after) или отдельной строкой. */
  function insert(before: string, after = "", block = false) {
    const el = area.current;
    const text = d.body;
    const s = el?.selectionStart ?? text.length;
    const e = el?.selectionEnd ?? text.length;
    const picked = text.slice(s, e);
    let chunk = before + picked + after;
    if (block) {
      const pre = s > 0 && text[s - 1] !== "\n" ? "\n\n" : s > 0 && text[s - 2] !== "\n" ? "\n" : "";
      chunk = `${pre}${chunk}\n\n`;
    }
    const body = text.slice(0, s) + chunk + text.slice(e);
    set({ body });
    requestAnimationFrame(() => {
      el?.focus();
      const pos = s + chunk.length - (block ? 2 : after.length);
      el?.setSelectionRange(pos, pos);
    });
  }

  /** Выбрали картинку: открыть окно обрезки. */
  function pickImage(file: File, target: "body" | "cover") {
    setError(null);
    if (!KB_IMAGE_TYPES.includes(file.type)) return setError("Картинка — PNG, JPEG или WebP.");
    setPicked({ file, target, url: URL.createObjectURL(file) });
  }

  function closeCrop() {
    if (picked) URL.revokeObjectURL(picked.url);
    setPicked(null);
  }

  async function placeImage(file: File, target: "body" | "cover") {
    const key = await uploadImage(file);
    closeCrop();
    if (target === "cover") set({ coverKey: key });
    else insert(`![${file.name.replace(/\.[^.]+$/, "")}](${key})`, "", true);
  }

  const cover = useFileDrop((files) => files[0] && pickImage(files[0], "cover"), picked !== null);
  const text = useFileDrop((files) => files[0] && pickImage(files[0], "body"), picked !== null || preview);

  function save() {
    setError(null);
    start(async () => {
      const r = await saveKbArticle(id, { ...d, category }, version);
      if (!r.ok) return setError(r.message);
      router.push(`/ems/kb/${r.id}`);
      router.refresh();
    });
  }

  const relatedTitles = new Map(titles.map((t) => [t.id, t.title]));
  const relatedOptions = titles.filter((t) => t.id !== id && !d.related.includes(t.id));

  return (
    <div className="grid gap-5">
      <section className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-2">
        <label className="grid content-start gap-1.5 md:col-span-2">
          <span className={label}>Заголовок</span>
          <input
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
            maxLength={KB_LIMITS.title}
            required
            className={field}
          />
        </label>
        <label className="grid content-start gap-1.5">
          <span className={label}>Категория</span>
          <select value={category} onChange={(e) => set({ category: e.target.value })} className={field}>
            <option value="">Без категории</option>
            {options.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {options.length ? null : (
            <span className="text-xs text-muted-foreground">
              Категорий в разделе пока нет: их создают на странице раздела.
            </span>
          )}
        </label>
        <fieldset className="m-0 grid content-start gap-1.5 border-0 p-0">
          <legend className={cn(label, "mb-1.5")}>Разделы</legend>
          <div className="flex flex-wrap gap-2">
            {KB_SECTIONS.map((s) => {
              const on = d.sections.includes(s);
              const can = editable.includes(s);
              return (
                <label
                  key={s}
                  title={can ? undefined : "Этот раздел правит не вы"}
                  className={cn(
                    "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[13px]",
                    on ? "border-primary/60 text-foreground" : "text-muted-foreground",
                    can ? "cursor-pointer" : "opacity-60",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!can}
                    className="accent-primary"
                    onChange={(e) =>
                      set({
                        sections: e.target.checked ? [...d.sections, s] : d.sections.filter((x) => x !== s),
                      })
                    }
                  />
                  {KB_SECTION_TITLE[s]}
                </label>
              );
            })}
          </div>
        </fieldset>
        <label className="grid content-start gap-1.5 md:col-span-2">
          <span className={label}>Кратко</span>
          <input
            value={d.summary}
            onChange={(e) => set({ summary: e.target.value })}
            maxLength={KB_LIMITS.summary}
            placeholder="Одна-две строки для карточки в каталоге"
            className={field}
          />
        </label>
        <div
          {...cover.zone}
          className={cn("grid content-start gap-1.5 md:col-span-2", cover.over && dropOver)}
        >
          <span className={label}>Обложка</span>
          <div className="flex flex-wrap items-center gap-3">
            {d.coverKey ? (
              // eslint-disable-next-line @next/next/no-img-element -- картинка через /media
              <img
                src={mediaUrl(d.coverKey)}
                alt=""
                className="aspect-video h-20 rounded-md border object-cover"
              />
            ) : null}
            <label className="inline-flex h-9 cursor-pointer items-center rounded-md bg-secondary px-3 text-sm text-secondary-foreground hover:bg-ink-700">
              {d.coverKey ? "Заменить" : "Загрузить картинку"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={picked !== null}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) pickImage(f, "cover");
                }}
              />
            </label>
            {d.coverKey ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => set({ coverKey: null })}>
                Убрать
              </Button>
            ) : null}
            <span className="text-xs text-muted-foreground">
              Рекомендуем 1600×900 (16:9). PNG, JPEG или WebP — можно перетащить или вставить через Ctrl+V
            </span>
          </div>
        </div>
      </section>

      <section
        {...text.zone}
        className={cn("grid gap-3 rounded-xl border bg-card p-5", text.over && dropOver)}
      >
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex rounded-md border p-0.5" role="tablist" aria-label="Режим">
            {(["Текст", "Предпросмотр"] as const).map((t, i) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={preview === (i === 1)}
                onClick={() => setPreview(i === 1)}
                className={cn(
                  "h-8 rounded-sm px-3 text-sm",
                  preview === (i === 1) ? "bg-secondary text-foreground" : "text-muted-foreground",
                )}
              >
                {t}
              </button>
            ))}
          </div>
          {!preview ? (
            <div className="ml-2 flex flex-wrap items-center gap-0.5">
              <ToolButton label="Заголовок" onClick={() => insert("## ", "", true)}>
                <Heading2Icon />
              </ToolButton>
              <ToolButton label="Жирный" onClick={() => insert("**", "**")}>
                <BoldIcon />
              </ToolButton>
              <ToolButton label="Курсив" onClick={() => insert("*", "*")}>
                <ItalicIcon />
              </ToolButton>
              <ToolButton label="Список" onClick={() => insert("- ", "", true)}>
                <ListIcon />
              </ToolButton>
              <ToolButton label="Ссылка" onClick={() => insert("[", "](https://)")}>
                <LinkIcon />
              </ToolButton>
              <label
                title="Картинка"
                aria-label="Картинка"
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-md hover:bg-accent [&_svg]:size-4"
              >
                <ImageIcon />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={picked !== null}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) pickImage(f, "body");
                  }}
                />
              </label>
              <ToolButton
                label="Видео"
                onClick={() => {
                  const url = window.prompt("Ссылка на видео (YouTube встроится в статью)");
                  if (url?.trim()) insert(`![Видео](${url.trim()})`, "", true);
                }}
              >
                <PlayCircleIcon />
              </ToolButton>
            </div>
          ) : null}
          <span className="ml-auto text-xs text-muted-foreground">
            {d.body.length} / {KB_LIMITS.body}
          </span>
        </div>
        {preview ? (
          <div className="min-h-64 rounded-md border bg-background p-4">
            <KbBody body={d.body} />
          </div>
        ) : (
          <textarea
            ref={area}
            value={d.body}
            onChange={(e) => set({ body: e.target.value })}
            maxLength={KB_LIMITS.body}
            rows={20}
            aria-label="Текст статьи"
            className={cn(field, "h-auto min-h-64 py-3 font-mono text-sm leading-relaxed")}
          />
        )}
        <p className="m-0 text-xs text-muted-foreground">
          Разметка как в Discord: текст можно скопировать оттуда («Копировать текст»). Абзацы — через пустую
          строку, «## » — заголовок для оглавления. Картинка и видео — отдельной строкой: кнопки на панели
          вставят их сами. Картинку можно перетащить в текст или вставить через Ctrl+V; рекомендуемая ширина —
          от 1200 пикселей.
        </p>
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-5">
        <span className={label}>Связанные статьи</span>
        {d.related.length ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {d.related.map((r) => (
              <li
                key={r}
                className="inline-flex h-8 items-center gap-1 rounded-full border pr-1 pl-3 text-[13px] text-foreground"
              >
                {relatedTitles.get(r) ?? `Статья ${r}`}
                <button
                  type="button"
                  aria-label="Убрать"
                  className="grid size-6 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                  onClick={() => set({ related: d.related.filter((x) => x !== r) })}
                >
                  <XIcon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {d.related.length < KB_LIMITS.related && relatedOptions.length ? (
          <select
            value=""
            aria-label="Добавить связанную статью"
            onChange={(e) => e.target.value && set({ related: [...d.related, Number(e.target.value)] })}
            className={cn(field, "max-w-md")}
          >
            <option value="">Добавить статью…</option>
            {relatedOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={pending || picked !== null || !d.title.trim()}>
          {id ? "Сохранить" : "Создать статью"}
        </Button>
        <Button variant="ghost" onClick={() => router.back()}>
          Отмена
        </Button>
        {id && !confirmDelete ? (
          <Button variant="ghost" className="ml-auto text-destructive" onClick={() => setConfirmDelete(true)}>
            Удалить статью
          </Button>
        ) : null}
        {id && confirmDelete ? (
          <span className="ml-auto flex gap-2">
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteKbArticle(id);
                  if (!r.ok) return setError(r.message);
                  router.push("/ems/kb");
                  router.refresh();
                })
              }
            >
              Да, удалить
            </Button>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Отмена
            </Button>
          </span>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 w-full text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      {picked ? (
        <ImageCropDialog
          key={picked.url}
          file={picked.file}
          url={picked.url}
          target={picked.target}
          title={d.title}
          category={category}
          onDone={(file) => placeImage(file, picked.target)}
          onClose={closeCrop}
        />
      ) : null}
    </div>
  );
}
