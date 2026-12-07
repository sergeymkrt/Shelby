"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type * as React from "react";
import { authClient } from "@/lib/auth-client";
import { loginHref, safeNext } from "@/lib/next-path";

/**
 * Кнопка входа: сразу уводит в Discord, после разрешения Discord возвращает на `next` (по умолчанию — на
 * эту же страницу). Не получилось — страница входа с пояснением. Без крутилки (README: одна зацикленная
 * анимация).
 */
export function LoginButton({
  next,
  children = "Войти через Discord",
  ...props
}: { next?: string } & Omit<React.ComponentProps<typeof Button>, "onClick" | "disabled" | "asChild">) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      {...props}
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const target = safeNext(next ?? location.pathname + location.search);
        const { error } = await authClient.signIn
          .social({ provider: "discord", callbackURL: target, errorCallbackURL: "/login" })
          .catch(() => ({ error: true }));
        if (error) {
          setPending(false);
          router.push(loginHref(target));
        }
      }}
    >
      {pending ? "Открываем Discord" : children}
    </Button>
  );
}
