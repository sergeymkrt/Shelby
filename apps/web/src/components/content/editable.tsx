"use client";

import { CONTENT_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { ImageIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { dropOver, useFileDrop } from "@/lib/use-file-drop";
import type * as React from "react";
import { useId, useState } from "react";
import { useBlock, useContentGetter } from "./edit-provider";
import { RichLine, RichText } from "./rich-text";

/** Рамка блока в режиме ✎: видно, что можно править. */
const editFrame = "rounded-md outline-1 outline-offset-4 outline-primary/50 outline-dashed";
const field =
  "w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px] text-foreground placeholder:text-muted-foreground";

/** Адрес картинки сайта по ключу в бакете. */
export const mediaUrl = (key: string) => `/media/${key}`;

/** Строка: заголовок, подпись. `as` — тег в обычном режиме. */
export function EText({
  k,
  as: Tag = "span",
  className,
  placeholder,
}: {
  k: string;
  as?: "h1" | "h2" | "h3" | "p" | "span";
  className?: string;
  placeholder?: string;
}) {
  const { value, set, editing } = useBlock(k, "text");
  if (!editing)
    return value.text ? (
      <Tag className={className}>
        <RichLine text={value.text} links={false} />
      </Tag>
    ) : null;
  return (
    <input
      aria-label={placeholder ?? k}
      value={value.text}
      maxLength={CONTENT_LIMITS.text}
      placeholder={placeholder ?? "Текст"}
      onChange={(e) => set({ kind: "text", text: e.target.value })}
      className={cn(className, editFrame, "block w-full bg-transparent")}
    />
  );
}

/** Текст с разметкой Discord. */
export function ERich({ k, className }: { k: string; className?: string }) {
  const { value, set, editing } = useBlock(k, "rich");
  const id = useId();
  if (!editing) return <RichText text={value.text} className={className} />;
  return (
    <div className={cn("grid gap-1.5", editFrame)}>
      <textarea
        aria-describedby={id}
        aria-label={k}
        value={value.text}
        maxLength={CONTENT_LIMITS.rich}
        rows={Math.min(14, Math.max(3, value.text.split("\n").length + 1))}
        onChange={(e) => set({ kind: "rich", text: e.target.value })}
        className={cn(field, "resize-y leading-relaxed")}
      />
      <span id={id} className="text-xs text-muted-foreground">
        Разметка как в Discord: текст можно скопировать оттуда («Копировать текст»). Пустая строка — новый
        абзац.
      </span>
    </div>
  );
}

/**
 * Ссылка: подпись и адрес. Пустой адрес — в обычном режиме ссылки нет. `children` — своё оформление
 * (например, карточка), получает подпись.
 */
export function ELink({
  k,
  className,
  children,
}: {
  k: string;
  className?: string;
  children?: (label: string) => React.ReactNode;
}) {
  const { value, set, editing } = useBlock(k, "link");
  if (!editing) {
    if (!value.href) return null;
    const body = children ? children(value.label) : value.label;
    return value.href.startsWith("/") ? (
      <Link href={value.href} className={className}>
        {body}
      </Link>
    ) : (
      <a href={value.href} className={className} target="_blank" rel="noopener noreferrer">
        {body}
      </a>
    );
  }
  return (
    <div className={cn("grid gap-2 p-1 sm:grid-cols-2", editFrame)}>
      <input
        aria-label="Подпись ссылки"
        placeholder="Подпись"
        value={value.label}
        maxLength={CONTENT_LIMITS.label}
        onChange={(e) => set({ ...value, label: e.target.value })}
        className={field}
      />
      <input
        aria-label="Адрес ссылки"
        placeholder="https://… или /путь — пусто, чтобы скрыть"
        value={value.href}
        maxLength={CONTENT_LIMITS.href}
        onChange={(e) => set({ ...value, href: e.target.value.trim() })}
        className={cn(field, "font-mono text-sm")}
      />
    </div>
  );
}

/** Картинка из хранилища сайта; в режиме ✎ — загрузить, описать, убрать. */
export function EImage({
  k,
  className,
  imgClassName,
}: {
  k: string;
  className?: string;
  imgClassName?: string;
}) {
  const { value, set, editing, media } = useBlock(k, "image");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/media", { method: "POST", body });
      const data = (await res.json()) as { key?: string; message?: string };
      if (!res.ok || !data.key) setError(data.message ?? "Не удалось загрузить.");
      else set({ ...value, src: data.key });
    } catch {
      setError("Не удалось загрузить: нет связи с сайтом.");
    } finally {
      setBusy(false);
    }
  };
  const { zone, over } = useFileDrop((files) => files[0] && void upload(files[0]), busy || !media);

  if (!editing) {
    if (!value.src) return null;
    return (
      <div className={className}>
        {/* Картинка отдаётся через /media/… с перенаправлением на бакет: next/image тут не помогает. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mediaUrl(value.src)} alt={value.alt} className={imgClassName} />
      </div>
    );
  }

  return (
    <div {...zone} className={cn("grid gap-2 p-2", editFrame, className, over && dropOver)}>
      {value.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaUrl(value.src)} alt={value.alt} className={imgClassName} />
      ) : (
        <div className="grid h-32 place-items-center rounded-md border border-dashed text-muted-foreground">
          <ImageIcon className="size-6" strokeWidth={1.5} />
        </div>
      )}
      {media ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center rounded-sm bg-secondary px-3 text-sm text-secondary-foreground hover:bg-ink-700">
            {busy ? "Загружаем" : value.src ? "Заменить" : "Загрузить картинку"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void upload(f);
              }}
            />
          </label>
          {value.src ? (
            <Button size="sm" variant="ghost" onClick={() => set({ ...value, src: null })}>
              Убрать
            </Button>
          ) : null}
          <span className="text-xs text-muted-foreground">
            PNG, JPEG или WebP до 5 МБ — можно перетащить или вставить через Ctrl+V
          </span>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">
          Хранилище картинок не настроено: задайте S3_* в apps/web/.env.
        </span>
      )}
      {error ? (
        <span role="alert" className="text-sm text-ems-foreground">
          {error}
        </span>
      ) : null}
      <input
        aria-label="Описание картинки"
        placeholder="Описание картинки (для тех, кто её не видит)"
        value={value.alt}
        maxLength={CONTENT_LIMITS.alt}
        onChange={(e) => set({ ...value, alt: e.target.value })}
        className={field}
      />
    </div>
  );
}

/** Вопросы и ответы. `filter` — строка поиска: показываются вопросы, где она есть. */
export function EFaq({ k, filter }: { k: string; filter?: string }) {
  const { value, set, editing } = useBlock(k, "faq");
  if (!editing) {
    const q = filter?.trim().toLowerCase();
    const items = q
      ? value.items.filter((i) => i.q.toLowerCase().includes(q) || i.a.toLowerCase().includes(q))
      : value.items;
    if (!items.length) return null;
    return (
      <div className="grid gap-2">
        {items.map((item, i) => (
          <details key={i} className="group rounded-lg border bg-card px-4 py-3" open={!!q}>
            <summary className="cursor-pointer list-none font-medium marker:hidden">
              <span className="mr-2 inline-block text-primary transition-transform group-open:rotate-90">
                ›
              </span>
              <RichLine text={item.q} links={false} />
            </summary>
            <RichText text={item.a} className="mt-3 text-muted-foreground" />
          </details>
        ))}
      </div>
    );
  }
  const update = (i: number, patch: Partial<{ q: string; a: string }>) =>
    set({ kind: "faq", items: value.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  return (
    <div className={cn("grid gap-3 p-1", editFrame)}>
      {value.items.map((item, i) => (
        <div key={i} className="grid gap-2 rounded-lg border bg-card p-3">
          <div className="flex gap-2">
            <input
              aria-label={`Вопрос ${i + 1}`}
              placeholder="Вопрос"
              value={item.q}
              maxLength={CONTENT_LIMITS.question}
              onChange={(e) => update(i, { q: e.target.value })}
              className={cn(field, "font-medium")}
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Удалить вопрос ${i + 1}`}
              onClick={() => set({ kind: "faq", items: value.items.filter((_, j) => j !== i) })}
            >
              <Trash2Icon />
            </Button>
          </div>
          <textarea
            aria-label={`Ответ ${i + 1}`}
            placeholder="Ответ — можно с разметкой Discord"
            value={item.a}
            rows={3}
            maxLength={CONTENT_LIMITS.rich}
            onChange={(e) => update(i, { a: e.target.value })}
            className={cn(field, "resize-y")}
          />
        </div>
      ))}
      {value.items.length < CONTENT_LIMITS.faqItems ? (
        <Button
          size="sm"
          variant="secondary"
          className="justify-self-start"
          onClick={() => set({ kind: "faq", items: [...value.items, { q: "", a: "" }] })}
        >
          <PlusIcon />
          Добавить вопрос
        </Button>
      ) : null}
    </div>
  );
}

/** Сколько вопросов в этих блоках FAQ подходят под строку поиска (пустая — все). */
export function useFaqCount(keys: readonly string[], filter: string): number {
  const get = useContentGetter();
  const q = filter.trim().toLowerCase();
  return keys
    .map((k) => get(k, "faq").items)
    .flat()
    .filter((i) => !q || i.q.toLowerCase().includes(q) || i.a.toLowerCase().includes(q)).length;
}
