"use client";

import type { SiteBlock } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { PencilIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { createContext, use, useCallback, useEffect, useMemo, useState, useTransition } from "react";
import type { LoadedBlocks } from "@/content/types";
import { saveContent } from "@/lib/content-actions";

interface EditContext {
  editing: boolean;
  media: boolean;
  get: <K extends SiteBlock["kind"]>(key: string, kind: K) => Extract<SiteBlock, { kind: K }>;
  set: (key: string, value: SiteBlock) => void;
}

const Ctx = createContext<EditContext | null>(null);

export function useBlock<K extends SiteBlock["kind"]>(key: string, kind: K) {
  const ctx = use(Ctx);
  if (!ctx) throw new Error("Блок контента вне <EditProvider>");
  return {
    value: ctx.get(key, kind),
    set: (v: Extract<SiteBlock, { kind: K }>) => ctx.set(key, v),
    editing: ctx.editing,
    media: ctx.media,
  };
}

/** Чтение любых блоков страницы — для подсчётов по нескольким блокам сразу. */
export function useContentGetter(): EditContext["get"] {
  const ctx = use(Ctx);
  if (!ctx) throw new Error("Блок контента вне <EditProvider>");
  return ctx.get;
}

const same = (a: SiteBlock, b: SiteBlock) => JSON.stringify(a) === JSON.stringify(b);
const LEAVE = "Есть несохранённые изменения. Уйти со страницы без сохранения?";

/**
 * Режим ✎ (§13): у техадминистратора внизу кнопка ✎ включает правку всех блоков страницы. Правки копятся
 * в браузере и публикуются одной кнопкой «Сохранить изменения»; уход со страницы с правками — с вопросом.
 */
export function EditProvider({
  page,
  blocks,
  canEdit,
  media,
  children,
}: {
  page: string;
  blocks: LoadedBlocks;
  canEdit: boolean;
  media: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const initial = useMemo(
    () => Object.fromEntries(Object.entries(blocks).map(([k, b]) => [k, b.value])),
    [blocks],
  );
  const [saved, setSaved] = useState<Record<string, SiteBlock>>(initial);
  const [draft, setDraft] = useState<Record<string, SiteBlock>>(initial);
  const [versions, setVersions] = useState<Record<string, number>>(() =>
    Object.fromEntries(Object.entries(blocks).map(([k, b]) => [k, b.version])),
  );
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Сервер прислал новые блоки (после сохранения или обновления страницы) — без правок берём их.
  const [seen, setSeen] = useState(blocks);
  if (seen !== blocks) {
    setSeen(blocks);
    setSaved(initial);
    setVersions(Object.fromEntries(Object.entries(blocks).map(([k, b]) => [k, b.version])));
    if (Object.keys(draft).every((k) => same(draft[k]!, saved[k]!))) setDraft(initial);
  }

  const dirty = Object.keys(draft).filter((k) => !same(draft[k]!, saved[k]!));

  useEffect(() => {
    if (!dirty.length) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    // Переход по ссылке внутри сайта: спросить раньше, чем его обработает Next.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank" || a.getAttribute("href")?.startsWith("#")) return;
      if (!window.confirm(LEAVE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty.length]);

  const get = useCallback(
    <K extends SiteBlock["kind"]>(key: string, kind: K) => {
      const v = draft[key];
      if (!v || v.kind !== kind) throw new Error(`Блок «${key}» не ${kind}`);
      return v as Extract<SiteBlock, { kind: K }>;
    },
    [draft],
  );
  const set = useCallback((key: string, value: SiteBlock) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setMessage(null);
  }, []);

  const save = () =>
    startTransition(async () => {
      const result = await saveContent(
        page,
        dirty.map((key) => ({ key, value: draft[key]!, version: versions[key] ?? 0 })),
      );
      if (!result.ok) {
        setMessage({ ok: false, text: result.message });
        return;
      }
      setSaved(draft);
      setVersions((v) => ({ ...v, ...result.versions }));
      setMessage({ ok: true, text: "Сохранено." });
      router.refresh();
    });

  const cancel = () => {
    setDraft(saved);
    setMessage(null);
  };

  const leave = () => {
    if (dirty.length && !window.confirm("Выйти из правки и отменить несохранённые изменения?")) return;
    cancel();
    setEditing(false);
  };

  return (
    <Ctx value={{ editing: canEdit && editing, media, get, set }}>
      {children}
      {canEdit ? (
        <div className="pointer-events-none fixed right-4 bottom-4 z-30 flex justify-end md:right-6 md:bottom-6">
          {editing ? (
            <div
              role="region"
              aria-label="Правка страницы"
              className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border bg-ink-900 p-2 shadow-lg"
            >
              <span className="px-2 text-sm text-muted-foreground">
                {message ? (
                  <span role="status" className={message.ok ? "text-success" : "text-ems-foreground"}>
                    {message.text}
                  </span>
                ) : dirty.length ? (
                  `Изменено блоков: ${dirty.length}`
                ) : (
                  "Правка страницы"
                )}
              </span>
              <Button size="sm" variant="ghost" onClick={cancel} disabled={!dirty.length || pending}>
                Отменить
              </Button>
              <Button size="sm" onClick={save} disabled={!dirty.length || pending}>
                {pending ? "Сохраняем" : "Сохранить изменения"}
              </Button>
              <Button size="sm" variant="secondary" onClick={leave} disabled={pending}>
                Готово
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label="Править страницу"
              title="Править страницу"
              className={cn(
                "pointer-events-auto inline-grid size-12 place-items-center rounded-full border bg-ink-900 text-muted-foreground shadow-lg transition-colors hover:text-primary",
              )}
            >
              <PencilIcon className="size-5" strokeWidth={1.75} />
            </button>
          )}
        </div>
      ) : null}
    </Ctx>
  );
}
