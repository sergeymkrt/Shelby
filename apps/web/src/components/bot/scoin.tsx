"use client";

import { formatScoin, SCOIN_KINDS } from "@shelby/core";
import { Button } from "@shelby/ui/button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ChipOption } from "@/components/family/automod-input";
import type { ScoinView as ScoinData } from "@/lib/bot-panel";
import { changeScoinBalance, type ScoinResult } from "@/lib/scoin-actions";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";
const label = "grid gap-1.5 text-sm font-medium";

const when = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** SCoin: сводка, ручная правка баланса, список балансов и движения. */
export function ScoinView({
  data,
  members,
  member,
  path,
}: {
  data: ScoinData;
  members: ChipOption[];
  member: string;
  path: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ScoinResult | null>(null);
  const [userId, setUserId] = useState(member);
  const [op, setOp] = useState<"add" | "sub" | "set">("add");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const name = (id: string) => members.find((m) => m.id === id)?.label ?? id;
  const total = data.accounts.reduce((n, a) => n + a.balance, 0);
  const balance = data.accounts.find((a) => a.userId === userId)?.balance;
  return (
    <div className="grid gap-6">
      <dl className="m-0 grid gap-3 sm:grid-cols-4">
        {[
          ["Игроков с балансом", data.accounts.length.toLocaleString("ru-RU")],
          ["SCoin у всех", total.toLocaleString("ru-RU")],
          ["Ставок за 7 дней", `${data.week.games} на ${data.week.bets.toLocaleString("ru-RU")}`],
          ["Выплачено за 7 дней", data.week.payouts.toLocaleString("ru-RU")],
        ].map(([k, v]) => (
          <div key={k} className="grid gap-1 rounded-xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{k}</dt>
            <dd className="m-0 font-display text-xl font-semibold">{v}</dd>
          </div>
        ))}
      </dl>

      <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="scoin-change">
        <h2 id="scoin-change" className="m-0 font-display text-lg font-semibold">
          Изменить баланс
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Выдать, списать или установить SCoin можно только здесь: в Discord таких команд нет. Нет баланса —
          сначала будет начислен стартовый ({formatScoin(data.startBalance)}). Правка пишется в лог «Игры».
        </p>
        <form
          className="grid gap-4 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await changeScoinBalance(userId, op, amount, note);
              setResult(r);
              if (r.ok) {
                setAmount("");
                setNote("");
                router.refresh();
              }
            });
          }}
        >
          <label className={`${label} md:col-span-2`}>
            Участник
            <select value={userId} onChange={(e) => setUserId(e.target.value)} className={control}>
              <option value="">Выберите…</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            {userId ? (
              <span className="text-xs font-normal text-muted-foreground">
                Сейчас: {balance === undefined ? "нет баланса" : formatScoin(balance)}
              </span>
            ) : null}
          </label>
          <label className={label}>
            Операция
            <select value={op} onChange={(e) => setOp(e.target.value as typeof op)} className={control}>
              <option value="add">Выдать</option>
              <option value="sub">Списать</option>
              <option value="set">Установить</option>
            </select>
          </label>
          <label className={label}>
            Сумма
            <input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={`${control} font-mono`}
            />
          </label>
          <label className={`${label} md:col-span-4`}>
            Причина
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              className={control}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 md:col-span-4">
            <Button type="submit" disabled={pending}>
              Применить
            </Button>
            {result ? (
              <p role="status" className={`m-0 text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
                {result.message}
              </p>
            ) : null}
          </div>
        </form>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2" aria-labelledby="scoin-top">
          <h2 id="scoin-top" className="m-0 font-display text-lg font-semibold">
            Балансы
          </h2>
          {data.accounts.length ? (
            <ol className="m-0 grid list-none gap-1 p-0">
              {data.accounts.map((a, i) => (
                <li
                  key={a.userId}
                  className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-sm"
                >
                  <span>
                    <span className="mr-2 inline-block w-6 text-right text-muted-foreground">{i + 1}.</span>
                    <Link
                      href={`${path}?view=scoin&member=${a.userId}`}
                      className="no-underline hover:underline"
                    >
                      {name(a.userId)}
                    </Link>
                  </span>
                  <span className="font-mono">{a.balance.toLocaleString("ru-RU")}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Ещё никто не играл.</p>
          )}
        </section>
        <section className="grid content-start gap-2" aria-labelledby="scoin-history">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="scoin-history" className="m-0 font-display text-lg font-semibold">
              {member ? `Движения: ${name(member)}` : "Последние движения"}
            </h2>
            {member ? (
              <Link href={`${path}?view=scoin`} className="text-sm">
                Все
              </Link>
            ) : null}
          </div>
          {data.history.length ? (
            <ul className="m-0 grid list-none gap-1 p-0">
              {data.history.map((h) => (
                <li key={h.id} className="grid gap-0.5 rounded-md border bg-card px-3 py-2 text-sm">
                  <span className="flex flex-wrap justify-between gap-2">
                    <span>
                      {member ? null : <>{name(h.userId)} · </>}
                      {SCOIN_KINDS[h.kind as keyof typeof SCOIN_KINDS] ?? h.kind}
                    </span>
                    <span className={`font-mono ${h.delta >= 0 ? "text-success" : "text-destructive"}`}>
                      {h.delta >= 0 ? "+" : ""}
                      {h.delta.toLocaleString("ru-RU")} → {h.balanceAfter.toLocaleString("ru-RU")}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {when(h.createdAt)} МСК
                    {h.note ? ` · ${h.note}` : ""}
                    {h.actorId ? ` · ${name(h.actorId)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Движений нет.</p>
          )}
        </section>
      </div>
    </div>
  );
}
