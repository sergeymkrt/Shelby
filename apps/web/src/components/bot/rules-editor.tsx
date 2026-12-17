"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { checkRules, resetRules, type RulesPreviewMessage, type RulesResult } from "@/lib/rules-actions";

/** Пример сообщений правил: текст и эмбеды с полосой цвета, как в Discord. */
function Preview({ messages }: { messages: RulesPreviewMessage[] }) {
  return (
    <div className="grid gap-3">
      {messages.map((m, i) => (
        <div key={i} className="grid gap-2 rounded-lg border bg-background p-3 text-sm">
          {m.content ? <p className="m-0 whitespace-pre-line">{m.content}</p> : null}
          {m.embeds.map((e, j) => (
            <div
              key={j}
              className="grid gap-1.5 rounded-md border-l-4 bg-muted px-3 py-2"
              style={
                e.color !== undefined
                  ? { borderLeftColor: `#${e.color.toString(16).padStart(6, "0")}` }
                  : undefined
              }
            >
              {e.title ? <span className="font-semibold">{e.title}</span> : null}
              {e.description ? <p className="m-0 whitespace-pre-line">{e.description}</p> : null}
              {e.fields?.map((f, k) => (
                <div key={k}>
                  <div className="text-xs font-semibold">{f.name}</div>
                  <div className="whitespace-pre-line text-muted-foreground">{f.value}</div>
                </div>
              ))}
              {e.footer ? <span className="text-xs text-muted-foreground">{e.footer}</span> : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Правила: JSON Discohook — правка, импорт файла, экспорт, пример, сброс к стандартным. */
export function RulesEditor({ initial, custom }: { initial: string; custom: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const [result, setResult] = useState<RulesResult | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const dirty = text !== initial;

  const run = (work: () => Promise<RulesResult>) =>
    start(async () => {
      const res = await work();
      setResult(res);
      if (res.ok) router.refresh();
    });

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "rules.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="rules">
      <header className="grid gap-1">
        <h2 id="rules" className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          Правила
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          JSON в формате Discohook: одно сообщение {'{"content": "...", "embeds": [...]}'} или несколько —{" "}
          {'{"messages": [...]}'}. {custom ? "Сейчас — свои правила." : "Сейчас — стандартные правила."}{" "}
          Публикация в канал — в разделе «Панели Discord».
        </p>
      </header>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        rows={16}
        spellCheck={false}
        aria-label="JSON правил"
        className="w-full rounded-md border border-input bg-muted px-3 py-2 font-mono text-xs text-foreground"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={pending || !dirty} onClick={() => run(() => checkRules(text, true))}>
          {pending ? "Сохраняем" : "Сохранить"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => checkRules(text, false))}
        >
          Предпросмотр
        </Button>
        <Button type="button" variant="outline" onClick={download}>
          Скачать JSON
        </Button>
        <Button type="button" variant="outline" onClick={() => file.current?.click()}>
          Загрузить файл
        </Button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json,text/plain"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setText(await f.text());
            e.target.value = "";
          }}
        />
        {custom ? (
          confirmReset ? (
            <>
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  setConfirmReset(false);
                  run(resetRules);
                }}
              >
                Точно сбросить правила?
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmReset(false)}>
                Отмена
              </Button>
            </>
          ) : (
            <Button type="button" variant="ghost" onClick={() => setConfirmReset(true)}>
              Сбросить к стандартным
            </Button>
          )
        ) : null}
        {dirty && !pending && !result ? (
          <span className="text-sm text-primary">Есть несохранённые изменения</span>
        ) : null}
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
        >
          {result.message}
        </p>
      ) : null}
      {result?.ok && result.preview.length ? <Preview messages={result.preview} /> : null}
    </section>
  );
}
