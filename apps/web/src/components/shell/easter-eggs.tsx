"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CONSOLE_HELLO,
  KONAMI_LINES,
  LOADING_CHANCE,
  LOADING_LINES,
  LOGO_LINES,
  pickLine,
} from "@/lib/easter";

/** Пасхалки оболочки (`lib/easter.ts`): тост, логотип, Konami, привет в консоли. */

const EVENT = "shelby:egg";
const KONAMI = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "KeyB",
  "KeyA",
];

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const say = (text: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: text }));

/** Пятый клик по логотипу подряд (за 2 секунды) — «разряд». Переход на главную не мешает. */
export function useLogoEgg() {
  const clicks = useRef<number[]>([]);
  return () => {
    const now = Date.now();
    clicks.current = [...clicks.current.filter((t) => now - t < 2000), now];
    if (clicks.current.length < 5) return;
    clicks.current = [];
    say(pickLine(LOGO_LINES));
    if (calm()) return;
    document.body.classList.remove("egg-shock");
    void document.body.offsetWidth; // перезапуск анимации
    document.body.classList.add("egg-shock");
    window.setTimeout(() => document.body.classList.remove("egg-shock"), 600);
  };
}

interface Parade {
  id: number;
  kind: "ems" | "famq";
}

export function EasterEggs() {
  const pathname = usePathname();
  const famq = pathname.startsWith("/famq");
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [parade, setParade] = useState<Parade | null>(null);

  useEffect(() => {
    const w = window as unknown as { __shelbyHello?: boolean };
    if (w.__shelbyHello) return;
    w.__shelbyHello = true;
    console.log(...CONSOLE_HELLO);
  }, []);

  useEffect(() => {
    let hide = 0;
    const onEgg = (e: Event) => {
      setToast({ id: Date.now(), text: (e as CustomEvent<string>).detail });
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setToast(null), 3500);
    };
    window.addEventListener(EVENT, onEgg);
    return () => {
      window.removeEventListener(EVENT, onEgg);
      window.clearTimeout(hide);
    };
  }, []);

  useEffect(() => {
    let at = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest("input, textarea, select, [contenteditable=true]")) return;
      at = e.code === KONAMI[at] ? at + 1 : e.code === KONAMI[0] ? 1 : 0;
      if (at < KONAMI.length) return;
      at = 0;
      const kind = famq ? "famq" : "ems";
      say(KONAMI_LINES[kind]);
      if (calm()) return;
      setParade({ id: Date.now(), kind });
      window.setTimeout(() => setParade(null), 4200);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [famq]);

  return (
    <>
      {parade ? (
        <div key={parade.id} aria-hidden className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
          {parade.kind === "ems" ? (
            <span className="egg-ambulance absolute bottom-6 text-5xl">🚑</span>
          ) : (
            Array.from({ length: 14 }, (_, i) => (
              <span
                key={i}
                className="egg-cap absolute -top-12 text-3xl"
                style={{ left: `${(i * 7 + (i % 3) * 3) % 96}%`, animationDelay: `${(i % 5) * 0.25}s` }}
              >
                🧢
              </span>
            ))
          )}
        </div>
      ) : null}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[61] flex justify-center px-4"
      >
        {toast ? (
          <span
            key={toast.id}
            className="egg-toast rounded-full border bg-card px-4 py-2 text-sm text-foreground shadow-lg"
          >
            {toast.text}
          </span>
        ) : null}
      </div>
    </>
  );
}

const noop = () => () => {};

/** Подпись под заготовкой загрузки — изредка. Только в браузере, чтобы не спорить с сервером. */
export function LoadingQuip() {
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const [line] = useState(() => (Math.random() < LOADING_CHANCE ? pickLine(LOADING_LINES) : null));
  return mounted && line ? <p className="m-0 text-xs text-muted-foreground italic">{line}</p> : null;
}
