"use client";

import { CLEANUP_GROUPS, CLEANUP_KEYS, CLEANUP_PHRASE, type CleanupKey } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { docField } from "@/components/docs/doc-upload";
import { cleanData } from "@/lib/cleanup-actions";

const PARTS = [
  { title: "Основное", keys: CLEANUP_KEYS.filter((k) => CLEANUP_GROUPS[k].main) },
  { title: "Дополнительно", keys: CLEANUP_KEYS.filter((k) => !CLEANUP_GROUPS[k].main) },
];

/** Ж8: отметить группы, набрать слово, подтвердить. */
export function CleanupForm({ counts }: { counts: Record<CleanupKey, number> }) {
  const router = useRouter();
  const [picked, setPicked] = useState<ReadonlySet<CleanupKey>>(new Set());
  const [phrase, setPhrase] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const keys = CLEANUP_KEYS.filter((k) => picked.has(k));
  const total = keys.reduce((n, k) => n + counts[k], 0);

  const toggle = (k: CleanupKey) => {
    setResult(null);
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(k)) next.add(k);
      return next;
    });
  };

  async function submit() {
    const what = keys.map((k) => `${CLEANUP_GROUPS[k].title} (${counts[k]})`).join(", ");
    if (
      !(await confirmAction(`Очистить данные? ${what}. Вернуть не получится.`, {
        action: "Очистить",
        danger: true,
      }))
    )
      return;
    start(async () => {
      try {
        const r = await cleanData(keys, phrase);
        setResult(r);
        if (!r.ok) return;
        setPicked(new Set());
        setPhrase("");
        router.refresh();
      } catch {
        setResult({ ok: false, message: "Не получилось: обновите страницу и проверьте, что удалено." });
      }
    });
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {PARTS.map((p) => (
        <fieldset key={p.title} disabled={pending} className="m-0 grid gap-3 rounded-xl border bg-card p-5">
          <legend className="sr-only">{p.title}</legend>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 font-display text-lg font-semibold">{p.title}</h2>
            {p === PARTS[0] ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setResult(null);
                  setPicked(new Set(p.keys));
                }}
              >
                Выбрать основное
              </Button>
            ) : null}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {p.keys.map((k) => (
              <label key={k} className="flex items-start gap-3 rounded-lg border bg-muted px-4 py-3">
                <input type="checkbox" className="mt-1" checked={picked.has(k)} onChange={() => toggle(k)} />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-sm font-medium">{CLEANUP_GROUPS[k].title}</span>
                  <span className="text-xs text-muted-foreground">{CLEANUP_GROUPS[k].hint}</span>
                </span>
                <span className="font-mono text-sm">{counts[k]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="grid gap-3 rounded-xl border bg-card p-5">
        <label className="grid max-w-sm gap-1.5 text-sm font-medium">
          Чтобы очистить, наберите {CLEANUP_PHRASE}
          <input
            value={phrase}
            autoComplete="off"
            onChange={(e) => setPhrase(e.target.value)}
            className={docField}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="destructive"
            disabled={pending || !keys.length || phrase.trim() !== CLEANUP_PHRASE}
          >
            {pending ? "Очищаем…" : "Очистить"}
          </Button>
          <span className="text-sm text-muted-foreground">Выбрано записей: {total}</span>
        </div>
        {result ? (
          <p
            role={result.ok ? "status" : "alert"}
            className={result.ok ? "m-0 text-sm" : "m-0 text-sm text-destructive"}
          >
            {result.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
