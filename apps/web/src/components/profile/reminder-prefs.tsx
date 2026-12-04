"use client";

import { REMINDER_TITLE, type Reminder, type ReminderPref, REMINDERS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useActionState } from "react";
import { type PrefsState, saveReminderPrefs } from "@/lib/notification-actions";

const box = "size-4 accent-[var(--color-primary)]";

/** Напоминания в профиле (А4): вид × «на сайте» / «в Discord». Обязательные уведомления не настраиваются. */
export function ReminderPrefs({ prefs }: { prefs: Record<Reminder, ReminderPref> }) {
  const [state, action, pending] = useActionState<PrefsState, FormData>(saveReminderPrefs, null);
  return (
    <form action={action} className="grid gap-4">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="h-9 pr-4 font-medium">Напоминание</th>
              <th className="h-9 px-3 text-center font-medium">На сайте</th>
              <th className="h-9 px-3 text-center font-medium">В Discord</th>
            </tr>
          </thead>
          <tbody>
            {REMINDERS.map((r) => (
              <tr key={r} className="border-b last:border-0">
                <td className="py-3 pr-4">
                  <input type="hidden" name="reminder" value={r} />
                  <span className="block font-medium">{REMINDER_TITLE[r].title}</span>
                  <span className="text-xs text-muted-foreground">{REMINDER_TITLE[r].hint}</span>
                </td>
                <td className="px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    name={`${r}.site`}
                    defaultChecked={prefs[r].site}
                    aria-label={`${REMINDER_TITLE[r].title} на сайте`}
                    className={box}
                  />
                </td>
                <td className="px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    name={`${r}.discord`}
                    defaultChecked={prefs[r].discord}
                    aria-label={`${REMINDER_TITLE[r].title} в Discord`}
                    className={box}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Решения по вашим заявлениям, отчётам, отпускам и взысканиям, кадровые изменения и служебные
        предупреждения приходят всегда — их не отключить.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Сохраняем" : "Сохранить"}
        </Button>
        {state ? (
          <span role="status" className={`text-sm ${state.ok ? "text-success" : "text-ems-foreground"}`}>
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
