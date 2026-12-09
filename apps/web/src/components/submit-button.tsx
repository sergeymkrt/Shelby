"use client";

import { Button } from "@shelby/ui/button";
import type * as React from "react";
import { useFormStatus } from "react-dom";

/**
 * Кнопка отправки формы с серверным действием: пока действие идёт, она неактивна —
 * видно, что нажатие принято, и второй раз не отправить.
 */
export function SubmitButton({ disabled, ...props }: Omit<React.ComponentProps<typeof Button>, "type">) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending || disabled} aria-busy={pending || undefined} {...props} />;
}
