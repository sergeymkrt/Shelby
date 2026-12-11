"use client";

import { Button } from "@shelby/ui/button";
import { useActionState, useState } from "react";

const input = "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground";

/**
 * Добавить канал сервера EMS. Текстовый — кнопкой «Выбрать канал в Discord» (Discord сам создаёт вебхук и отдаёт
 * сайту) или ссылкой вебхука; голосовой — ID и названием.
 */
export function ServerChannelForm({
  add,
  connect,
  notice,
}: {
  connect: (form: FormData) => Promise<void>;
  notice?: { ok: boolean; text: string } | null;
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
        <p className="m-0 text-xs text-muted-foreground">
          «Выбрать канал в Discord» откроет окно Discord: выберите канал и нажмите «Авторизовать» — Discord
          создаст вебхук и передаст его сайту. Нужно право «Управлять вебхуками» на сервере EMS. Название и
          категорию заполните, если канала ещё нет в списке слева.
        </p>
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
          <input
            name="name"
            required={kind === "voice"}
            maxLength={100}
            placeholder="заявки"
            className={input}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Категория</span>
          <input name="parentName" maxLength={100} placeholder="необязательно" className={input} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {kind === "text" ? (
          <Button type="submit" size="sm" formAction={connect} formNoValidate>
            Выбрать канал в Discord
          </Button>
        ) : (
          <Button type="submit" size="sm" disabled={pending}>
            Добавить
          </Button>
        )}
        {state ? (
          <span
            role={state.ok ? "status" : "alert"}
            className={`text-sm ${state.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {state.message}
          </span>
        ) : notice ? (
          <span
            role={notice.ok ? "status" : "alert"}
            className={`text-sm ${notice.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {notice.text}
          </span>
        ) : null}
      </div>
      {kind === "text" ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Или вставить ссылку вебхука</summary>
          <div className="mt-3 grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-xs text-muted-foreground">
                Discord: настройки канала → Интеграции → Вебхуки → «Новый вебхук» → «Копировать URL вебхука».
                Ссылка — секрет: кто её знает, пишет в канал. Название канала тогда обязательно.
              </span>
              <input
                name="webhook"
                type="password"
                autoComplete="off"
                placeholder="https://discord.com/api/webhooks/…"
                className={input}
              />
            </label>
            <div>
              <Button type="submit" size="sm" variant="secondary" disabled={pending}>
                Добавить по ссылке
              </Button>
            </div>
          </div>
        </details>
      ) : null}
    </form>
  );
}
