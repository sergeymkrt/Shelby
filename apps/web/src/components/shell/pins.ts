"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Закреплённые ссылки левой панели. Пока нет входа — в браузере (localStorage);
 * после входа (этап 2) переедут в базу, чтобы жить на всех устройствах.
 */
const KEY = "shelby:pins";
const EMPTY: string[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: string[] } = { raw: null, value: EMPTY };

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

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePins() {
  const pins = useSyncExternalStore(subscribe, read, () => EMPTY);
  const toggle = useCallback((href: string) => {
    const cur = read();
    const next = cur.includes(href) ? cur.filter((h) => h !== href) : [...cur, href];
    localStorage.setItem(KEY, JSON.stringify(next));
    listeners.forEach((l) => l());
  }, []);
  return { pins, toggle };
}
