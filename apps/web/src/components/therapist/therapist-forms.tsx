"use client";

import { QUALIFICATION_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { control, EmployeePicker, Result, type WorkEmployee } from "@/components/work/fields";
import type { QualificationActionResult } from "@/lib/qualification-actions";

function useRun() {
  const router = useRouter();
  const [result, setResult] = useState<QualificationActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<QualificationActionResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { result, pending, run };
}

/** Выдать «Терапевта»: сотрудник, ссылка на заявление или результат экзамена, комментарий. */
export function GrantTherapistForm({
  employees,
  grant,
}: {
  employees: WorkEmployee[];
  grant: (raw: unknown) => Promise<QualificationActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [userId, setUserId] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [comment, setComment] = useState("");
  return (
    <div className="grid gap-3">
      <EmployeePicker label="Сотрудник" employees={employees} value={userId} onChange={setUserId} />
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Заявление или результат экзамена</span>
        <input
          value={link}
          maxLength={QUALIFICATION_LIMITS.link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Ссылка: /r/… или https://…"
          className={control}
        />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Комментарий</span>
        <input
          value={comment}
          maxLength={QUALIFICATION_LIMITS.comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Необязательно"
          className={control}
        />
      </label>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => grant({ userId: userId ?? "", link, comment }),
              () => {
                setUserId(null);
                setLink("");
                setComment("");
              },
            )
          }
        >
          Выдать квалификацию
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}

/** Отозвать — с причиной. */
export function RevokeTherapistButton({
  revoke,
}: {
  revoke: (raw: unknown) => Promise<QualificationActionResult>;
}) {
  const { result, pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open)
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Отозвать
      </Button>
    );
  return (
    <div className="grid w-full gap-2">
      <input
        value={reason}
        maxLength={QUALIFICATION_LIMITS.comment}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Причина отзыва"
        aria-label="Причина отзыва"
        className={control}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => run(() => revoke(reason))}
        >
          Отозвать
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Не отзывать
        </Button>
      </div>
      <Result result={result} />
    </div>
  );
}
