"use client";

import { LOG_ACTION_LABELS } from "@shelby/core";
import { MAINTENANCE_LABELS, type MaintenanceOp } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { MaintenanceView } from "@/lib/bot-panel";
import { type MaintenanceResult, requestMaintenance } from "@/lib/maintenance-actions";

const when = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(iso);
  return new Date(t).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function duration(from: string | null): string {
  if (!from) return "—";
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(from)) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин`;
}

const ACTIONS: { op: MaintenanceOp; hint: string; confirm?: string }[] = [
  {
    op: "reload",
    hint: "Сбросить кэш контрактов, перечитать цвет, реестр команд, дни рождения и кэш сервера. Бот не останавливается.",
  },
  { op: "backup", hint: "Снимок базы в хранилище S3, как ночной бэкап." },
  {
    op: "restart",
    hint: "Процесс бота завершится, Railway запустит его заново (Restart Policy «On Failure»). Настройки и данные не удаляются; около минуты бот не отвечает.",
    confirm: "Перезапустить бота? Около минуты он не будет отвечать в Discord.",
  },
];

/** Вкладка «Обслуживание»: состояние бота, бэкап, действия, ошибки, служебные ключи. */
export function Maintenance({ data }: { data: MaintenanceView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<MaintenanceResult | null>(null);
  const waiting = data.jobs.some((j) => j.status === "pending");
  // Пока бот выполняет поручение — обновлять страницу.
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [waiting, router]);
  const s = data.status;
  const b = data.backup;
  const stopped = s?.loops.filter((l) => !l.running) ?? [];
  return (
    <div className="grid gap-6">
      <section className="grid gap-3 rounded-xl border bg-card p-5" aria-labelledby="bot-state">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="bot-state" className="m-0 font-display text-lg font-semibold">
            Состояние бота
          </h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-sm ${data.online ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}
          >
            {data.online ? "Работает" : s ? "Не отвечает" : "Нет данных"}
          </span>
        </div>
        {s ? (
          <dl className="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Последний сигнал", `${when(s.at)} МСК`],
              ["Работает", `${duration(s.startedAt)} (с ${when(s.startedAt)})`],
              ["Связь с Discord", s.ping === null ? "нет соединения" : `${s.ping} мс`],
              ["Сервер", s.guild ? `${s.guild.name}, ${s.guild.members} участников` : "не найден"],
              [
                "Модули",
                `${s.modules.loaded} загружено${s.modules.failed.length ? `, не загрузились: ${s.modules.failed.join(", ")}` : ""}`,
              ],
              ["Команд", String(s.commands)],
              ["Версия", s.version ?? "—"],
              ["Схема базы", s.schema ?? "—"],
              ["Память", `${s.memoryMb} МБ, Node ${s.node}`],
            ].map(([k, v]) => (
              <div key={k} className="grid gap-0.5">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="m-0 font-mono text-[13px]">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            Бот ещё не присылал состояние: он пишет его раз в минуту после запуска новой версии.
          </p>
        )}
        {s ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Планировщики: {s.loops.length - stopped.length} из {s.loops.length} работают
            </summary>
            <ul className="m-0 mt-2 grid list-none gap-1 p-0">
              {s.loops.map((l) => (
                <li key={l.label} className={l.running ? "" : "text-destructive"}>
                  {l.running ? "🟢" : "🔴"} {l.label}
                  {l.next ? <span className="text-muted-foreground"> · следующий {when(l.next)}</span> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-5" aria-labelledby="bot-actions">
        <h2 id="bot-actions" className="m-0 font-display text-lg font-semibold">
          Действия
        </h2>
        <ul className="m-0 grid list-none gap-3 p-0">
          {ACTIONS.map((a) => (
            <li key={a.op} className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap">
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{MAINTENANCE_LABELS[a.op]}</span>
                <span className="text-sm text-muted-foreground">{a.hint}</span>
              </div>
              <Button
                className="shrink-0"
                variant={a.op === "restart" ? "destructive" : "outline"}
                disabled={pending || waiting || (a.op === "restart" && !data.online)}
                onClick={() => {
                  if (a.confirm && !window.confirm(a.confirm)) return;
                  start(async () => {
                    const r = await requestMaintenance(a.op);
                    setResult(r);
                    if (r.ok) router.refresh();
                  });
                }}
              >
                {MAINTENANCE_LABELS[a.op]}
              </Button>
            </li>
          ))}
        </ul>
        {result ? (
          <p role="status" className={`m-0 text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
            {result.message}
          </p>
        ) : null}
        <p className="m-0 text-sm text-muted-foreground">
          Пересобрать панели в Discord — во вкладке «Панели Discord», без перезапуска.
        </p>
        {data.jobs.length ? (
          <div className="grid gap-1 text-sm">
            <span className="font-medium">Последние поручения</span>
            <ul className="m-0 grid list-none gap-1 p-0">
              {data.jobs.map((j) => (
                <li key={j.id} className="text-muted-foreground">
                  {when(j.at)} · {j.ops.map((o) => MAINTENANCE_LABELS[o as MaintenanceOp] ?? o).join(", ")} —{" "}
                  {j.status === "pending" ? (
                    "ждёт бота…"
                  ) : j.status === "failed" ? (
                    <span className="text-destructive">не получилось: {j.error}</span>
                  ) : (
                    <span className="whitespace-pre-wrap text-foreground">{j.result ?? "готово"}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          className="grid content-start gap-2 rounded-xl border bg-card p-5"
          aria-labelledby="bot-backup"
        >
          <h2 id="bot-backup" className="m-0 font-display text-lg font-semibold">
            Бэкап
          </h2>
          {b ? (
            <dl className="m-0 grid gap-1 text-sm">
              <div>
                <dt className="inline text-muted-foreground">Последняя попытка: </dt>
                <dd className="inline">
                  {when(String(b.at ?? ""))} —{" "}
                  {b.ok ? (
                    <span className="text-success">успешно</span>
                  ) : (
                    <span className="text-destructive">ошибка: {String(b.error ?? "")}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">Последний успешный: </dt>
                <dd className="inline">{when(String(b.last_ok_at ?? ""))}</dd>
              </div>
              {b.key ? (
                <div>
                  <dt className="inline text-muted-foreground">Файл: </dt>
                  <dd className="inline font-mono text-[13px]">
                    {String(b.key)}
                    {typeof b.size === "number" ? ` · ${(b.size / 1048576).toFixed(1)} МБ` : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Бэкапов ещё не было.</p>
          )}
          <p className="m-0 text-sm text-muted-foreground">
            Плановый бэкап — каждую ночь по МСК. Восстановление — командой из docs/deploy.md.
          </p>
        </section>

        <section
          className="grid content-start gap-2 rounded-xl border bg-card p-5"
          aria-labelledby="bot-errors"
        >
          <h2 id="bot-errors" className="m-0 font-display text-lg font-semibold">
            Ошибки
          </h2>
          <p className="m-0 text-sm text-muted-foreground">За сутки: {data.errors.day}</p>
          {data.errors.items.length ? (
            <ul className="m-0 grid list-none gap-1 p-0 text-sm">
              {data.errors.items.map((e) => (
                <li key={e.id} className="grid gap-0.5 rounded-md border px-3 py-2">
                  <span>
                    {LOG_ACTION_LABELS[e.action] ?? e.action}
                    <span className="text-muted-foreground">
                      {" "}
                      · {e.createdAt.slice(0, 16).replace("T", " ")} МСК
                    </span>
                  </span>
                  {e.message ? <span className="line-clamp-2 text-muted-foreground">{e.message}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Ошибок нет.</p>
          )}
        </section>
      </div>

      <details className="rounded-xl border bg-card p-5">
        <summary className="cursor-pointer font-display text-lg font-semibold">
          Служебные поля (только просмотр)
        </summary>
        <p className="mt-2 mb-3 text-sm text-muted-foreground">
          Их меняет только бот: ID сообщений, отметки отправки, состояние бэкапа. Ручного редактора нет, чтобы
          не сломать работу бота.
        </p>
        <dl className="m-0 grid gap-2 text-sm">
          {data.service.map((f) => (
            <div key={f.key} className="grid gap-0.5">
              <dt>
                {f.label} <code className="text-muted-foreground">{f.key}</code>
              </dt>
              <dd className="m-0 font-mono text-[12px] break-all text-muted-foreground">{f.value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
