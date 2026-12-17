"use client";

import { Button } from "@shelby/ui/button";
import { useState, useTransition } from "react";
import { toggleGameSignup } from "@/lib/famq-actions";

/** «Записаться» / «Снять запись» на игру (Е5): как кнопка под анонсом в Discord. */
export function SignupButton({ eventId, joined }: { eventId: number; joined: boolean }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant={joined ? "outline" : "default"}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await toggleGameSignup(eventId);
            setNote({ ok: res.ok, text: res.message });
          })
        }
      >
        {pending ? "…" : joined ? "Снять запись" : "Записаться"}
      </Button>
      {note ? (
        <span role="status" className={`text-sm ${note.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {note.text}
        </span>
      ) : null}
    </span>
  );
}
