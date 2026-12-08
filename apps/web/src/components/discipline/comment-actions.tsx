"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";

const area =
  "w-full resize-y rounded-md border border-input bg-card px-3 py-2 text-[15px] text-foreground placeholder:text-muted-foreground";

type Result = { ok: boolean; message: string };

export interface CommentAction {
  label: string;
  variant?: "default" | "secondary" | "ems" | "ghost";
  /** Комментарий обязателен (отказ, отмена). */
  needsComment?: boolean;
  confirm?: string;
  run: (comment: string) => Promise<Result>;
}

/** Решение с комментарием: несколько кнопок над одним полем; сервер всё равно проверит права. */
export function CommentActions({
  actions,
  label = "Комментарий",
  placeholder,
  title,
}: {
  actions: CommentAction[];
  label?: string;
  placeholder?: string;
  title?: string;
}) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  if (!actions.length) return null;
  const go = async (a: CommentAction) => {
    if (a.needsComment && !comment.trim()) {
      setResult({ ok: false, message: "Напишите комментарий." });
      return;
    }
    if (a.confirm && !(await confirmAction(a.confirm, { action: a.label, danger: a.variant === "ems" })))
      return;
    start(async () => {
      const r = await a.run(comment);
      setResult(r);
      if (r.ok) {
        setComment("");
        router.refresh();
      }
    });
  };
  return (
    <div className="grid gap-3">
      {title ? <h3 className="m-0 text-sm font-medium">{title}</h3> : null}
      <label className="grid gap-1.5">
        <span className="text-sm text-muted-foreground">
          {label}
          {actions.every((a) => a.needsComment)
            ? " (обязателен)"
            : actions.some((a) => a.needsComment)
              ? " (обязателен для отказа)"
              : ""}
        </span>
        <textarea
          rows={2}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={placeholder}
          className={area}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button key={a.label} variant={a.variant ?? "default"} onClick={() => go(a)} disabled={pending}>
            {a.label}
          </Button>
        ))}
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
        >
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
