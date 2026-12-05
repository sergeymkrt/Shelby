"use client";

import { PSID_LIMITS, type PsidRules } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { savePsidRules } from "@/lib/psid-actions";

const field =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

/**
 * Проверки PSID (Ж4): справочник фракций, канал PSID для постов о графике и напоминаний, упоминание роли
 * PSID, за сколько минут напомнить, пояснение на странице графика.
 */
export function PsidRulesEditor({
  version,
  initial,
  channels,
}: {
  version: number;
  initial: PsidRules;
  channels: { channelId: string; name: string; parentName: string | null }[];
}) {
  const router = useRouter();
  const [factions, setFactions] = useState(initial.factions.join(", "));
  const [channelId, setChannelId] = useState(initial.channelId ?? "");
  const [mentionRole, setMentionRole] = useState(initial.mentionRole);
  const [remind, setRemind] = useState(String(initial.remindMinutes));
  const [note, setNote] = useState(initial.note);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await savePsidRules(version, {
        factions: factions.split(/[,\n]/),
        channelId: channelId || null,
        mentionRole,
        remindMinutes: remind.trim() === "" ? 0 : Number(remind),
        note,
      });
      setResult(r);
      if (r.ok) router.refresh();
    });

  const missing = initial.channelId && !channels.some((c) => c.channelId === initial.channelId);

  return (
    <div className="grid gap-5">
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Фракции через запятую</span>
        <input value={factions} onChange={(e) => setFactions(e.target.value)} className={field} />
        <span className="text-xs text-muted-foreground">
          До {PSID_LIMITS.factions} фракций, название — до {PSID_LIMITS.faction} знаков. Убранная фракция
          остаётся в прошлых результатах.
        </span>
      </label>
      <label className="grid gap-1.5 sm:max-w-md">
        <span className="text-sm font-medium">Канал PSID для постов о графике и напоминаний</span>
        <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={field}>
          <option value="">Без постов в канал</option>
          {missing ? <option value={initial.channelId!}>Канал удалён ({initial.channelId})</option> : null}
          {channels.map((c) => (
            <option key={c.channelId} value={c.channelId}>
              {c.parentName ? `${c.parentName} / ` : ""}#{c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={mentionRole} onChange={(e) => setMentionRole(e.target.checked)} />
        Упоминать роль отдела PSID в постах
      </label>
      <label className="grid gap-1.5 sm:max-w-xs">
        <span className="text-sm font-medium">Напомнить за, минут</span>
        <input
          type="number"
          min={0}
          max={PSID_LIMITS.remindMinutes}
          value={remind}
          onChange={(e) => setRemind(e.target.value)}
          className={cn(field, "font-mono")}
        />
        <span className="text-xs text-muted-foreground">
          0 — не напоминать. Ответственному и в канал PSID.
        </span>
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Пояснение на странице графика</span>
        <textarea
          rows={2}
          maxLength={PSID_LIMITS.note}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending} onClick={save}>
          Сохранить новую версию
        </Button>
        {result ? (
          <span
            role={result.ok ? "status" : "alert"}
            className={`text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {result.message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
