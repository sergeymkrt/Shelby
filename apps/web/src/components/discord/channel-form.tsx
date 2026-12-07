"use client";

import { Button } from "@shelby/ui/button";
import { useActionState } from "react";

export interface ChannelOption {
  channelId: string;
  name: string;
  parentName: string | null;
}

/** Строка блока «Каналы»: что публикуется, выбор канала и «Сохранить». */
export function ChannelForm({
  title,
  hint,
  current,
  channels,
  save,
}: {
  title: string;
  hint: string;
  current: string | null;
  channels: ChannelOption[];
  save: (
    prev: { ok: boolean; message: string } | null,
    form: FormData,
  ) => Promise<{ ok: boolean; message: string } | null>;
}) {
  const [state, action, pending] = useActionState(save, null);
  const missing = current && !channels.some((c) => c.channelId === current);
  return (
    <form action={action} className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <label className="grid gap-1.5">
        <span className="text-[15px] font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground">{hint}</span>
        <select
          key={current ?? ""}
          name="channelId"
          defaultValue={current ?? ""}
          className="h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground"
        >
          <option value="">Не публиковать</option>
          {missing ? <option value={current}>Канал удалён ({current})</option> : null}
          {channels.map((c) => (
            <option key={c.channelId} value={c.channelId}>
              {c.parentName ? `${c.parentName} / ` : ""}#{c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          Сохранить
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
