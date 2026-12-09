"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { savePins } from "@/lib/pin-actions";

/**
 * Закреплённые ссылки левой панели. Вошедшему — из базы (одни на всех устройствах), гостю — из браузера.
 * localStorage остаётся кэшем: панель рисуется сразу, без ожидания сервера.
 */
const KEY = "shelby:pins";
const EMPTY: string[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: string[] } = { raw: null, value: EMPTY };
/** Вошёл ли человек: тогда каждое изменение уходит и на сервер. */
let synced = false;

function read(): string[] {
  const raw = localStorage.getItem(KEY);
  if (raw !== cache.raw) {
    let value: string[] = EMPTY;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) value = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      value = EMPTY;
    }
    cache = { raw, value };
  }
  return cache.value;
}

function write(next: string[]) {
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Сверка с сервером при загрузке сайта. `server` — сохранённое в базе (null — ещё не сохраняли: тогда
 * переносим закреплённое в этом браузере, чтобы оно не пропало).
 */
export function PinsSync({ server }: { server: string[] | null }) {
  // Обновление страницы приносит новый массив с тем же содержимым — сверяем по тексту.
  const saved = server === null ? null : JSON.stringify(server);
  useEffect(() => {
    synced = true;
    if (saved === null) {
      const local = read();
      if (local.length) savePins(local).catch(() => {});
    } else if (saved !== JSON.stringify(read())) {
      write(JSON.parse(saved) as string[]);
    }
    return () => {
      synced = false;
    };
  }, [saved]);
  return null;
}

export function usePins() {
  const pins = useSyncExternalStore(subscribe, read, () => EMPTY);
  const toggle = useCallback((href: string) => {
    const cur = read();
    const next = cur.includes(href) ? cur.filter((h) => h !== href) : [...cur, href];
    write(next);
    // Не вышло — останется в браузере, при следующей загрузке сверится.
    if (synced) savePins(next).catch(() => {});
  }, []);
  return { pins, toggle };
}
