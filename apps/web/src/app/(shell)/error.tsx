"use client";

import { Button } from "@shelby/ui/button";
import { EmptyState } from "@shelby/ui/empty-state";
import { TriangleAlertIcon } from "lucide-react";

/** Ошибка на странице: оболочка остаётся, страницу можно загрузить заново. */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <EmptyState
      tone="error"
      icon={<TriangleAlertIcon strokeWidth={1.75} />}
      title="Страница не загрузилась"
      actions={<Button onClick={reset}>Загрузить снова</Button>}
    >
      Попробуйте ещё раз. Если ошибка повторится, сообщите техадминистратору код{" "}
      <span className="font-mono text-foreground">{error.digest ?? "без кода"}</span>.
    </EmptyState>
  );
}
