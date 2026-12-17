"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { runPayout } from "@/lib/contract-actions";
import type { PayoutHistoryRow, PayoutPreview } from "@/lib/contracts-admin";

const when = (iso: string) => {
  const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Moscow" });
};

/** Выплаты: расчёт следующей (без записи), подтверждение, история и файлы прошлых выплат. */
export function ContractPayouts({
  preview,
  history,
}: {
  preview: PayoutPreview;
  history: PayoutHistoryRow[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [showFile, setShowFile] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const nothing = preview.ids.length === 0;

  const pay = () =>
    start(async () => {
      const res = await runPayout(preview.ids);
      setResult(res);
      setConfirm(false);
      router.refresh();
    });

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-xl border bg-card p-4" aria-labelledby="payout-next">
        <h3 id="payout-next" className="m-0 font-display text-base font-semibold">
          Следующая выплата
        </h3>
        {nothing ? (
          <p className="m-0 text-sm text-muted-foreground">
            Выплачивать нечего: новых одобренных отчётов нет.
          </p>
        ) : (
          <>
            <p className="m-0 text-sm">
              Одобренных отчётов: <b>{preview.approved}</b>
              {preview.rejected ? (
                <>
                  , отклонённых закроется: <b>{preview.rejected}</b>
                </>
              ) : null}
              . Получателей: <b>{preview.lines.length}</b>, сумма: <b>{preview.total}</b>.
            </p>
            {preview.lines.length ? (
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-1 font-normal">Static</th>
                    <th className="py-1 font-normal">Участник</th>
                    <th className="py-1 font-normal">Отчётов</th>
                    <th className="py-1 text-right font-normal">Сумма</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.lines.map((l, i) => (
                    <tr key={i} className="border-t">
                      <td className="py-1 font-mono">{l.staticId}</td>
                      <td className="py-1">{l.memberName ?? "—"}</td>
                      <td className="py-1">{l.count}</td>
                      <td className="py-1 text-right">{l.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {preview.content ? (
              <div className="grid gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="justify-self-start"
                  aria-expanded={showFile}
                  onClick={() => setShowFile(!showFile)}
                >
                  {showFile ? "Скрыть файл" : `Файл: ${preview.fileName}`}
                </Button>
                {showFile ? (
                  <pre className="m-0 max-h-72 overflow-auto rounded-md border bg-background p-3 text-xs">
                    {preview.content}
                  </pre>
                ) : null}
              </div>
            ) : null}
            <p className="m-0 text-sm text-muted-foreground">
              {preview.remove
                ? "Сообщения отчётов бот удалит из канала после выплаты."
                : "Сообщения отчётов бот пометит выплаченными."}{" "}
              Повторное нажатие выплату не повторит.
            </p>
            <div className="flex flex-wrap gap-2">
              {confirm ? (
                <>
                  <Button type="button" disabled={pending} onClick={pay}>
                    Да, провести выплату на {preview.total}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setConfirm(false)}>
                    Отмена
                  </Button>
                </>
              ) : (
                <Button type="button" disabled={pending} onClick={() => setConfirm(true)}>
                  Провести выплату
                </Button>
              )}
            </div>
          </>
        )}
        {result ? (
          <p
            role={result.ok ? "status" : "alert"}
            className={`m-0 text-sm ${result.ok ? "text-success" : "text-destructive"}`}
          >
            {result.message}
          </p>
        ) : null}
      </section>

      <section className="grid gap-2" aria-labelledby="payout-history">
        <h3 id="payout-history" className="m-0 font-display text-base font-semibold">
          История выплат
        </h3>
        {history.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">Выплат ещё не было.</p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {history.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border p-3 text-sm"
              >
                <span className="font-medium">#{p.id}</span>
                <span className="text-muted-foreground">{when(p.createdAt)}</span>
                {p.actorName ? <span>{p.actorName}</span> : null}
                <span>
                  одобренных {p.approved}, закрыто отклонённых {p.rejected}, получателей {p.recipients}
                </span>
                <span className="font-medium">{p.total}</span>
                {p.fileName ? (
                  <a href={`/famq/bot/payout-file/${p.id}`} className="text-info underline">
                    Скачать {p.fileName}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
