"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { completeRoleTask } from "@/lib/member-actions";

/**
 * Что выдать и снять в Discord руками: бота на сервере EMS нет. «Выдано» — сайт сразу считает роли такими,
 * а при следующем входе человека сверит с Discord.
 */
export function RoleTask({
  userId,
  task,
  canComplete,
}: {
  userId: string;
  task: { id: number; add: string[]; remove: string[]; nickPrefix: string | null };
  canComplete: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="note" className="grid gap-2 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm">
      <span className="font-medium">Поменяйте роли в Discord вручную</span>
      <ul className="m-0 grid gap-0.5 pl-5">
        {task.add.length ? <li>Выдать: {task.add.join(", ")}</li> : null}
        {task.remove.length ? <li>Снять: {task.remove.join(", ")}</li> : null}
        {task.nickPrefix ? <li>Начало ника: «{task.nickPrefix} | …»</li> : null}
      </ul>
      {canComplete ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await completeRoleTask(userId, task.id);
                setError(r.ok ? null : r.message);
                if (r.ok) router.refresh();
              })
            }
          >
            Выдано
          </Button>
          {error ? (
            <span role="alert" className="text-ems-foreground">
              {error}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              Отметится и само, когда сотрудник зайдёт на сайт с новыми ролями.
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}
