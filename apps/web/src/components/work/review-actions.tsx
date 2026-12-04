"use client";

import { WORK_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Result } from "./fields";

type Act = () => Promise<{ ok: boolean; message: string }>;
type Decide = (comment: string) => Promise<{ ok: boolean; message: string }>;

/**
 * Проверка отчёта о работе: комментарий (при отказе — обязателен), «Принять», «Отклонить»; «Взять»
 * (бронь 30 минут) и «Снять бронь». Действия привязаны к отчёту на сервере.
 */
export function WorkReviewActions({
  approve,
  reject,
  take,
  release,
  takenNote,
}: {
  approve?: Decide;
  reject?: Decide;
  take?: Act;
  release?: Act;
  /** «Взял Имя, 12:30» — чужая или своя бронь. */
  takenNote?: string;
}) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        setComment("");
        router.refresh();
      }
    });
  return (
    <div className="grid gap-2">
      {takenNote ? <p className="m-0 text-xs text-muted-foreground">{takenNote}</p> : null}
      {approve || reject ? (
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={WORK_LIMITS.comment}
          placeholder="Комментарий; при отказе причина обязательна"
          aria-label="Комментарий"
          className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm"
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {approve ? (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(() => approve(comment))}>
            Принять
          </Button>
        ) : null}
        {reject ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => run(() => reject(comment))}
          >
            Отклонить
          </Button>
        ) : null}
        {take ? (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(take)}>
            Взять
          </Button>
        ) : null}
        {release ? (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(release)}>
            Снять бронь
          </Button>
        ) : null}
      </div>
      <Result result={result} />
    </div>
  );
}
