"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const EVERY_MS = 60_000;
/** Вернулись на вкладку: не чаще. */
const RETURN_MS = 15_000;
/** Здесь пишут и правят: обновление могло бы помешать. */
const SKIP = /^\/(admin|r|ems\/forms|ems\/documents|login)(\/|$)/;
const FIELD =
  "input, textarea, select, button, label, summary, canvas, [contenteditable=true], [draggable=true]";

/**
 * Свежие данные без перезагрузки: раз в минуту и при возврате на вкладку. Не трогает страницу, на которой
 * человек уже что-то ввёл или нажал, — до перехода на другую; и пока открыто окно или сайт не отвечает
 * (выкладка): иначе Next перезагрузил бы вкладку целиком, и введённое пропало бы.
 */
export function AutoRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const touched = useRef(false);

  useEffect(() => {
    touched.current = false;
    if (SKIP.test(pathname)) return;
    let last = Date.now();
    let checking = false;
    let stopped = false;
    const busy = () =>
      stopped ||
      touched.current ||
      document.visibilityState !== "visible" ||
      !!document.querySelector('[role="dialog"], [role="alertdialog"]');

    const refresh = async () => {
      if (checking || busy() || !navigator.onLine) return;
      checking = true;
      last = Date.now();
      try {
        const r = await fetch("/api/ping", { cache: "no-store" });
        if (r.ok && !busy()) router.refresh();
      } catch {
        // Сайт не ответил: попробуем через минуту.
      } finally {
        checking = false;
      }
    };
    const onInput = () => {
      touched.current = true;
    };
    const onPointer = (e: Event) => {
      const el = e.target as Element | null;
      if (el?.closest?.("main") && el.closest(FIELD)) touched.current = true;
    };
    const onVisible = () => {
      if (Date.now() - last >= RETURN_MS) void refresh();
    };
    const timer = setInterval(() => void refresh(), EVERY_MS);
    document.addEventListener("input", onInput, true);
    document.addEventListener("drop", onInput, true);
    document.addEventListener("paste", onInput, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("drop", onInput, true);
      document.removeEventListener("paste", onInput, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, pathname, search]);
  return null;
}
