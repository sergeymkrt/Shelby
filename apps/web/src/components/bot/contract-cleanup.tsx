"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type ContractActionResult, countClear, runClear } from "@/lib/contract-actions";

const control =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-50";

const KINDS: [string, string][] = [
  ["reports", "Все отчёты"],
  ["user_reports", "Отчёты одного участника"],
  ["categories", "Каталог (категории, опции) вместе с отчётами"],
  ["all", "Все данные контрактов (каталог, отчёты, выплаты, панели)"],
];

/** Очистка данных контрактов: сначала подсчёт, потом подтверждение. Как «Очистка» у бота. */
export function ContractCleanup({ members }: { members: { discordId: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState("reports");
  const [member, setMember] = useState("");
  const [counted, setCounted] = useState<ContractActionResult | null>(null);
  const [done, setDone] = useState<ContractActionResult | null>(null);
  const needMember = kind === "user_reports";

  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4" aria-labelledby="contracts-clear">
      <h3 id="contracts-clear" className="m-0 font-display text-base font-semibold">
        Очистка данных
      </h3>
      <p className="m-0 text-sm text-muted-foreground">
        Удаляет записи насовсем. Сообщения в Discord не трогает. Сначала посчитайте, что будет удалено.
      </p>
      <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
        <label className="grid gap-1 text-sm sm:col-span-2">
          Что удалить
          <select
            className={control}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setCounted(null);
            }}
          >
            {KINDS.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {needMember ? (
          <label className="grid gap-1 text-sm">
            Участник
            <select
              className={control}
              value={member}
              onChange={(e) => {
                setMember(e.target.value);
                setCounted(null);
              }}
            >
              <option value="">Выберите…</option>
              {members.map((m) => (
                <option key={m.discordId} value={m.discordId}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={pending || (needMember && !member)}
          onClick={() =>
            start(async () => {
              setDone(null);
              setCounted(await countClear(kind, needMember ? member : null));
            })
          }
        >
          Посчитать
        </Button>
        {counted?.ok ? (
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await runClear(kind, needMember ? member : null);
                setDone(res);
                setCounted(null);
                router.refresh();
              })
            }
          >
            Удалить насовсем
          </Button>
        ) : null}
      </div>
      {counted ? (
        <p
          role={counted.ok ? "status" : "alert"}
          className={`m-0 text-sm ${counted.ok ? "" : "text-destructive"}`}
        >
          {counted.message}
        </p>
      ) : null}
      {done ? (
        <p
          role={done.ok ? "status" : "alert"}
          className={`m-0 text-sm ${done.ok ? "text-success" : "text-destructive"}`}
        >
          {done.message}
        </p>
      ) : null}
    </section>
  );
}
