"use client";

import { Button } from "@shelby/ui/button";
import { useActionState, useState } from "react";

const input = "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground";

/**
 * Добавить канал сервера EMS: текстовый — ссылкой вебхука (её создают в Discord: настройки канала →
 * Интеграции → Вебхуки → «Копировать URL вебхука»), голосовой — ID и названием.
 */
export function ServerChannelForm({
  add,
}: {
  add: (
    prev: { ok: boolean; message: string } | null,
    form: FormData,
  ) => Promise<{ ok: boolean; message: string } | null>;
}) {
  const [state, action, pending] = useActionState(add, null);
  const [kind, setKind] = useState<"text" | "voice">("text");
  return (
    <form action={action} className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <span className="text-[15px] font-semibold">Добавить канал</span>
      <fieldset className="m-0 flex flex-wrap gap-4 border-0 p-0 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="kind"
            value="text"
            checked={kind === "text"}
            onChange={() => setKind("text")}
          />
          Текстовый (вебхук)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="kind"
            value="voice"
            checked={kind === "voice"}
            onChange={() => setKind("voice")}
          />
          Голосовой (для экзаменов)
        </label>
      </fieldset>
      {kind === "text" ? (
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Ссылка вебхука</span>
          <span className="text-xs text-muted-foreground">
            Discord: настройки канала → Интеграции → Вебхуки → «Новый вебхук» → «Копировать URL вебхука».
            Ссылка — секрет: кто её знает, пишет в канал.
          </span>
          <input
            name="webhook"
            type="password"
            autoComplete="off"
            required
            placeholder="https://discord.com/api/webhooks/…"
            className={input}
          />
        </label>
      ) : (
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">ID канала</span>
          <span className="text-xs text-muted-foreground">
            ПКМ по каналу → «Копировать ID канала» (нужен режим разработчика в настройках Discord).
          </span>
          <input name="channelId" inputMode="numeric" required className={input} />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Название, как в Discord</span>
          <input name="name" required maxLength={100} placeholder="заявки" className={input} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Категория</span>
          <input name="parentName" maxLength={100} placeholder="необязательно" className={input} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          Добавить
        </Button>
        {state ? (
          <span
            role={state.ok ? "status" : "alert"}
            className={`text-sm ${state.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
