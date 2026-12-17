"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { changeMemberPoints, type PointsResult } from "@/lib/points-actions";

const control =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-50";

/** Ручное начисление, списание или установка баланса. Повтор не применится: сверка с балансом на экране. */
export function PointsForm({ memberId, balance }: { memberId: string; balance: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [op, setOp] = useState<"add" | "remove" | "set">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<PointsResult | null>(null);
  return (
    <form
      className="grid gap-2 sm:grid-cols-[10rem_8rem_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await changeMemberPoints(memberId, op, Number(amount), reason, balance);
          setResult(res);
          if (res.ok) {
            setAmount("");
            setReason("");
          }
          router.refresh();
        });
      }}
    >
      <label className="grid gap-1 text-sm">
        Действие
        <select className={control} value={op} onChange={(e) => setOp(e.target.value as typeof op)}>
          <option value="add">Начислить</option>
          <option value="remove">Списать</option>
          <option value="set">Установить баланс</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Баллов
        <input
          className={control}
          type="number"
          min={0}
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Причина (необязательно)
        <input
          className={control}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <Button type="submit" disabled={pending || amount === ""}>
        Применить
      </Button>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm sm:col-span-4 ${result.ok ? "text-success" : "text-destructive"}`}
        >
          {result.message}
        </p>
      ) : null}
    </form>
  );
}
