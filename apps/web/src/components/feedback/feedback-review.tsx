"use client";

import { FEEDBACK_STATUS_TITLE, FEEDBACK_STATUSES, FEEDBACK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useState, useTransition } from "react";
import { updateFeedback } from "@/lib/feedback-actions";

const field =
  "w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

/** Разбор замечания: статус и ответ автору (автор получит уведомление). */
export function FeedbackReview({ id, status, reply }: { id: number; status: string; reply: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid gap-2 border-t pt-3 sm:grid-cols-[180px_1fr_auto] sm:items-start"
      action={(form) =>
        startTransition(async () => {
          setSaved(false);
          const res = await updateFeedback(form);
          setError(res.ok ? null : (res.message ?? "Не сохранилось."));
          setSaved(res.ok);
        })
      }
    >
      <input type="hidden" name="id" value={id} />
      <select name="status" defaultValue={status} aria-label="Статус" className={`${field} h-9`}>
        {FEEDBACK_STATUSES.map((s) => (
          <option key={s} value={s}>
            {FEEDBACK_STATUS_TITLE[s]}
          </option>
        ))}
      </select>
      <textarea
        name="reply"
        defaultValue={reply ?? ""}
        rows={2}
        maxLength={FEEDBACK_LIMITS.reply}
        aria-label="Ответ автору"
        placeholder="Ответ автору (для «Не будет» — обязательно)"
        className={`${field} py-2`}
      />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Сохраняем…" : "Сохранить"}
      </Button>
      {error ? (
        <p role="alert" className="m-0 text-sm text-ems-foreground sm:col-span-3">
          {error}
        </p>
      ) : saved ? (
        <p className="m-0 text-xs text-success sm:col-span-3">Сохранено, автор получит уведомление.</p>
      ) : null}
    </form>
  );
}
