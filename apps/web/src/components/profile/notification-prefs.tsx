"use client";

import {
  NOTIFICATION_GROUP_INFO,
  NOTIFICATION_GROUP_SECTIONS,
  type NotificationGroup,
  type ReminderPref,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useActionState } from "react";
import { type PrefsState, saveNotificationPrefs } from "@/lib/notification-actions";

const box = "size-4 accent-[var(--color-primary)]";

/**
 * Уведомления в профиле (А4, №114): какие группы приходят на сайт. В Discord уведомления не уходят: бота на
 * сервере EMS нет. Прежнее «только в Discord» считается включённым на сайте. Видны группы по доступам
 * человека и те, что ему уже приходили; любую можно выключить.
 */
export function NotificationPrefs({
  groups,
  prefs,
}: {
  groups: readonly NotificationGroup[];
  prefs: Partial<Record<NotificationGroup, ReminderPref>>;
}) {
  const [state, action, pending] = useActionState<PrefsState, FormData>(saveNotificationPrefs, null);
  return (
    <form action={action} className="grid gap-4">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="h-9 pr-4 font-medium">Уведомления</th>
              <th className="h-9 px-3 text-center font-medium">Присылать</th>
            </tr>
          </thead>
          {NOTIFICATION_GROUP_SECTIONS.map((section) => {
            const list = groups.filter((g) => NOTIFICATION_GROUP_INFO[g].section === section.key);
            if (!list.length) return null;
            return (
              <tbody key={section.key}>
                <tr>
                  <th
                    colSpan={2}
                    className="pt-4 pb-1 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                  >
                    {section.title}
                  </th>
                </tr>
                {list.map((g) => {
                  const info = NOTIFICATION_GROUP_INFO[g];
                  const pref = prefs[g] ?? { site: true, discord: true };
                  return (
                    <tr key={g} className="border-b last:border-0">
                      <td className="py-3 pr-4">
                        <input type="hidden" name="group" value={g} />
                        <span className="block font-medium">{info.title}</span>
                        <span className="text-xs text-muted-foreground">{info.hint}</span>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          name={`${g}.site`}
                          defaultChecked={pref.site || pref.discord}
                          aria-label={`${info.title} на сайте`}
                          className={box}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Выключенное не появится в колокольчике. В личные сообщения Discord уведомления не приходят. Сами
        заявления, взыскания и запросы остаются на своих страницах и в блоке «Ждёт вас».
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
