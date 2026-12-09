"use client";

import { type DragEvent, useEffect, useState } from "react";

interface Zone {
  el: HTMLElement;
  onFiles: (files: File[]) => void;
}

/** Места загрузки, открытые на странице сейчас. */
const zones = new Set<Zone>();
/** Место, над которым был указатель или фокус последним: туда идёт Ctrl+V, если мест несколько. */
let lastTouched: HTMLElement | null = null;
let listening = false;

const hasFiles = (t: DataTransfer | null) => !!t && [...t.types].includes("Files");
const zoneOf = (target: EventTarget | null) =>
  target instanceof Node ? [...zones].find((z) => z.el.contains(target)) : undefined;

function onPaste(e: ClipboardEvent) {
  const files = [...(e.clipboardData?.files ?? [])];
  if (e.defaultPrevented || !files.length || !zones.size) return;
  // Из Word и таблиц вместе с картинкой приходит текст: в поле ввода нужен он.
  const target = e.target as HTMLElement | null;
  const editable = !!target?.closest?.("input, textarea, [contenteditable=true]");
  if (editable && e.clipboardData?.types.includes("text/plain")) return;
  const all = [...zones];
  const zone =
    zoneOf(target) ??
    all.find((z) => z.el.matches(":hover")) ??
    all.find((z) => z.el === lastTouched) ??
    (all.length === 1 ? all[0] : undefined);
  if (!zone) return;
  e.preventDefault();
  zone.onFiles(files);
}

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener("paste", onPaste);
  const touch = (e: Event) => {
    const zone = zoneOf(e.target);
    if (zone) lastTouched = zone.el;
  };
  document.addEventListener("pointerover", touch);
  document.addEventListener("focusin", touch);
  // Файл мимо места загрузки: не дать браузеру открыть его вместо страницы с заполненной формой.
  const guard = (e: globalThis.DragEvent) => {
    if (zones.size && !e.defaultPrevented && hasFiles(e.dataTransfer)) e.preventDefault();
  };
  window.addEventListener("dragover", guard);
  window.addEventListener("drop", guard);
}

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (ok: (f: File) => void, fail: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (e: Entry[]) => void, fail: (e: unknown) => void) => void };
};

/** Все файлы перетащенной папки, с вложенными; путь — для сортировки по имени. */
async function walk(entry: Entry, out: File[], limit: number): Promise<void> {
  if (out.length >= limit) return;
  if (entry.isFile && entry.file) {
    const f = await new Promise<File>((ok, fail) => entry.file!(ok, fail));
    Object.defineProperty(f, "webkitRelativePath", { value: entry.fullPath.replace(/^\//, "") });
    out.push(f);
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries отдаёт папку частями по ~100: читаем, пока не придёт пусто.
    for (;;) {
      const part = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!part.length) break;
      for (const e of part) await walk(e, out, limit);
    }
  }
}

/** Файлы из перетаскивания: обычные — как есть, папки — со всем содержимым (не больше 2000 файлов). */
async function droppedFiles(t: DataTransfer): Promise<File[]> {
  // Записи берутся сразу: после первого await список перетаскивания уже пуст.
  const entries = [...t.items]
    .map((i) => (i.kind === "file" ? (i.webkitGetAsEntry?.() as Entry | null) : null))
    .filter((e): e is Entry => !!e);
  if (!entries.some((e) => e.isDirectory)) return [...t.files];
  const out: File[] = [];
  for (const e of entries) await walk(e, out, 2000);
  return out;
}

/**
 * Место загрузки файлов: перетаскивание (и папок) и Ctrl+V. `zone` — в свойства элемента, `over` — над ним держат
 * файл. Ctrl+V идёт в место с фокусом или под указателем, а если оно на странице одно — в него.
 */
export function useFileDrop(onFiles: (files: File[]) => void, disabled = false) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [over, setOver] = useState(false);

  // Без списка зависимостей: обработчик каждый раз свежий.
  useEffect(() => {
    if (!el || disabled) return;
    listen();
    const zone = { el, onFiles };
    zones.add(zone);
    return () => {
      zones.delete(zone);
    };
  });

  return {
    over: over && !disabled,
    zone: {
      ref: setEl,
      onDragOver: (e: DragEvent) => {
        if (disabled || !hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (disabled || !hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        droppedFiles(e.dataTransfer)
          .then((files) => files.length && onFiles(files))
          .catch(() => onFiles([...e.dataTransfer.files]));
      },
    },
  };
}

/** Обводка места загрузки, пока над ним держат файл. */
export const dropOver = "rounded-md outline-2 outline-offset-4 outline-dashed outline-primary";
