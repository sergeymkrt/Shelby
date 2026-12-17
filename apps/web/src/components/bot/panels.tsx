"use client";

import { BOT_PANELS, PANEL_STATES, type PanelPreview, type PanelState } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { FamilyChannelOption } from "@/components/family/settings-form";
import type { PanelEntry, PanelJobView } from "@/lib/bot-panel";
import { requestPanels } from "@/lib/panel-actions";

const control =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-50";

const STATE_CLASS: Record<PanelState, string> = {
  ok: "bg-success/15 text-success",
  missing: "bg-destructive/15 text-destructive",
  none: "bg-muted text-muted-foreground",
  noperm: "bg-destructive/15 text-destructive",
  error: "bg-destructive/15 text-destructive",
};

const BUTTON_STYLE: Record<number, string> = {
  1: "bg-[#5865f2] text-white",
  3: "bg-[#248046] text-white",
  4: "bg-[#da373c] text-white",
};

const time = (d: Date) =>
  d.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Пример сообщения панели: эмбеды и кнопки, как в Discord. */
function Preview({ preview }: { preview: PanelPreview }) {
  return (
    <div className="grid gap-2 rounded-lg border bg-background p-3 text-sm">
      {preview.content ? <p className="m-0 whitespace-pre-line">{preview.content}</p> : null}
      {preview.embeds.map((e, i) => (
        <div
          key={i}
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
      {preview.rows.map((row, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          {row.map((b, j) => (
            <span
              key={j}
              className={`rounded px-3 py-1 text-xs font-medium ${BUTTON_STYLE[b.style] ?? "bg-secondary text-secondary-foreground"}`}
            >
              {b.emoji ? `${b.emoji} ` : ""}
              {b.label}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Вкладка «Панели Discord»: реестр, проверка, публикация и обновление через бота. */
export function Panels({
  panels,
  checkedAt,
  jobs,
  channels,
}: {
  panels: PanelEntry[];
  checkedAt: Date | null;
  jobs: PanelJobView[];
  channels: FamilyChannelOption[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const channelName = new Map(channels.map((c) => [c.channelId, c.name]));
  const waiting = jobs.some((j) => j.status === "pending");

  // Пока бот не выполнил задание — обновлять страницу.
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [waiting, router]);

  const act = (job: Parameters<typeof requestPanels>[0]) =>
    start(async () => {
      const res = await requestPanels(job);
      setResult(res);
      setConfirm(null);
      if (res.ok) router.refresh();
    });

  return (
    <div className="grid gap-4">
      <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
        <p className="m-0 flex-1 text-sm text-muted-foreground">
          {checkedAt
            ? `Бот проверял панели ${time(checkedAt)}.`
            : "Бот ещё не проверял панели: нажмите «Проверить все»."}
          {waiting ? " Бот выполняет задание…" : ""}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={pending || waiting}
          onClick={() => act({ op: "check" })}
        >
          Проверить все
        </Button>
        <Button
          type="button"
          disabled={pending || waiting}
          onClick={() => act({ op: "refresh", kind: null })}
        >
          Обновить все
        </Button>
        {result ? (
          <p
            role={result.ok ? "status" : "alert"}
            className={`m-0 w-full text-sm ${result.ok ? "text-success" : "text-destructive"}`}
          >
            {result.message}
          </p>
        ) : null}
      </section>

      <ul className="m-0 grid list-none gap-3 p-0">
        {BOT_PANELS.map((kind) => {
          const entry = panels.find((p) => p.key === kind.key);
          const places = entry?.places ?? [];
          const types = kind.channelTypes ?? [];
          const choices = channels.filter((c) => types.includes(c.type));
          const chosen = target[kind.key] ?? "";
          const replaces = !kind.many && places.some((p) => p.state !== "none");
          return (
            <li key={kind.key} className="grid gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid gap-0.5">
                  <h3 className="m-0 font-display text-base font-semibold">{kind.title}</h3>
                  <p className="m-0 text-sm text-muted-foreground">{kind.description}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entry?.preview ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-expanded={open === kind.key}
                      onClick={() => setOpen(open === kind.key ? null : kind.key)}
                    >
                      {open === kind.key ? "Скрыть пример" : "Пример"}
                    </Button>
                  ) : null}
                  {places.length ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending || waiting}
                      onClick={() => act({ op: "refresh", kind: kind.key })}
                    >
                      Обновить
                    </Button>
                  ) : null}
                </div>
              </div>

              {places.length ? (
                <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                  {places.map((p, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE_CLASS[p.state]}`}>
                        {PANEL_STATES[p.state]}
                      </span>
                      {p.channelId ? <span>#{channelName.get(p.channelId) ?? p.channelId}</span> : null}
                      {p.url ? (
                        <a href={p.url} target="_blank" rel="noreferrer" className="text-info underline">
                          Открыть в Discord
                        </a>
                      ) : null}
                      {p.detail ? <span className="text-muted-foreground">{p.detail}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-sm text-muted-foreground">
                  {checkedAt ? "Не опубликована." : "Неизвестно: бот ещё не проверял."}
                </p>
              )}

              {open === kind.key && entry?.preview ? <Preview preview={entry.preview} /> : null}

              <div className="flex flex-wrap items-center gap-2">
                {kind.publish === "channel" ? (
                  <>
                    <select
                      value={chosen}
                      aria-label={`Канал для панели «${kind.title}»`}
                      onChange={(e) => {
                        setTarget({ ...target, [kind.key]: e.target.value });
                        setConfirm(null);
                      }}
                      className={`${control} max-w-72`}
                    >
                      <option value="">Выберите канал…</option>
                      {choices.map((c) => (
                        <option key={c.channelId} value={c.channelId}>
                          #{c.name}
                          {c.parentName ? ` · ${c.parentName}` : ""}
                        </option>
                      ))}
                    </select>
                    {confirm === kind.key ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={pending}
                          onClick={() => act({ op: "publish", kind: kind.key, channelId: chosen })}
                        >
                          {replaces ? "Да, выложить и убрать старую" : "Да, опубликовать"}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                          Отмена
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!chosen || pending || waiting}
                        onClick={() => setConfirm(kind.key)}
                      >
                        Опубликовать
                      </Button>
                    )}
                  </>
                ) : null}
                {kind.publish === "forum" ? (
                  confirm === kind.key ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() => act({ op: "publish", kind: kind.key, channelId: "" })}
                      >
                        Да, опубликовать заново
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                        Отмена
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending || waiting}
                      onClick={() => setConfirm(kind.key)}
                    >
                      Опубликовать в форум
                    </Button>
                  )
                ) : null}
                {kind.publish === "bot" ? (
                  <span className="text-sm text-muted-foreground">
                    Публикуют в Discord командой {kind.command}.
                  </span>
                ) : null}
                {kind.settings ? (
                  <Link
                    href={`/famq/bot/${kind.settings.tab}${kind.settings.anchor ? `#${kind.settings.anchor}` : ""}`}
                    className="text-sm text-info underline"
                  >
                    {kind.publish === "setting" ? "Выбрать канал" : "Настройки панели"}
                  </Link>
                ) : null}
              </div>
              {confirm === kind.key && replaces ? (
                <p className="m-0 text-sm text-muted-foreground">
                  Эта панель бывает только одна: старое сообщение бот удалит.
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {jobs.length ? (
        <section className="grid gap-2" aria-labelledby="panel-jobs">
          <h2 id="panel-jobs" className="m-0 font-display text-lg font-semibold">
            Последние действия
          </h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {jobs.map((j) => (
              <li key={j.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <span className="font-medium">{j.what}</span>
                  <span className="text-muted-foreground">
                    {time(j.at)}
                    {j.actorName ? ` · ${j.actorName}` : ""}
                  </span>
                  <span
                    className={
                      j.status === "done"
                        ? "text-success"
                        : j.status === "failed"
                          ? "text-destructive"
                          : "text-muted-foreground"
                    }
                  >
                    {j.status === "done"
                      ? "выполнено"
                      : j.status === "failed"
                        ? "не получилось"
                        : "ждёт бота"}
                  </span>
                </div>
                {j.lines.map((l, i) => (
                  <p key={i} className="m-0 whitespace-pre-line break-words text-muted-foreground">
                    {l}
                  </p>
                ))}
                {j.error ? <p className="m-0 text-destructive">{j.error}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
