"use client";

import { Button } from "@shelby/ui/button";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Кнопка входа: уводит в Discord, после разрешения Discord возвращает на `next`. Без крутилки (README: одна зацикленная анимация). */
export function LoginButton({ next }: { next: string }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      size="lg"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const { error } = await authClient.signIn.social({
          provider: "discord",
          callbackURL: next,
          errorCallbackURL: "/login",
        });
        if (error) setPending(false);
      }}
    >
      {pending ? "Открываем Discord" : "Войти через Discord"}
    </Button>
  );
}
