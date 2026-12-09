"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@shelby/ui/dropdown-menu";
import { cn } from "@shelby/ui/utils";
import { BellIcon, CheckCheckIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RichLine } from "@/components/content/rich-text";
import { formatMsk } from "@/lib/format";
import { readAll, type RecentNotification, recentNotifications } from "@/lib/notification-actions";

/** «5 мин назад», «3 ч назад», дальше суток — дата и время МСК. */
function ago(iso: string, now: number): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (min < 1) return "только что";
  if (min < 60) return `${min} мин назад`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} ч назад`;
  return formatMsk(new Date(iso));
}

/**
 * Колокольчик в Header: последние уведомления в меню — посмотреть, не уходя со страницы. Список
 * загружается при открытии; переход по уведомлению отмечает его прочитанным (/notifications/[id]).
 */
export function NotificationBell({ unread, className }: { unread: number; className: string }) {
  const router = useRouter();
  const [items, setItems] = useState<RecentNotification[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);
  const [pending, start] = useTransition();

  const load = () => {
    setNow(Date.now());
    setFailed(false);
    recentNotifications()
      .then(setItems)
      .catch(() => setFailed(true));
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger
        className={cn(className, "cursor-pointer border-0 bg-transparent")}
        aria-label={unread ? `Уведомления: непрочитанных ${unread}` : "Уведомления"}
        title="Уведомления"
      >
        <BellIcon strokeWidth={1.75} />
        {unread ? (
          <span
            aria-hidden
            className="absolute top-1 right-1 inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 font-mono text-[11px] leading-none font-semibold text-primary-foreground"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(92vw,380px)]">
        <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
          <span className="text-sm font-medium">Уведомления</span>
          {unread ? <span className="text-xs text-muted-foreground">новых: {unread}</span> : null}
        </div>
        <div className="scrollbar-thin grid max-h-[min(60vh,440px)] gap-px overflow-y-auto">
          {failed ? (
            <p className="m-0 px-3 py-4 text-sm text-ems-foreground">
              Не удалось загрузить. Откройте все уведомления.
            </p>
          ) : items === null ? (
            <p className="m-0 px-3 py-4 text-sm text-muted-foreground">Загрузка…</p>
          ) : items.length === 0 ? (
            <p className="m-0 px-3 py-4 text-sm text-muted-foreground">Уведомлений пока нет.</p>
          ) : (
            items.map((n) => (
              <DropdownMenuItem key={n.id} asChild className="h-auto items-start py-2">
                {/* Обычная ссылка: переход перерисует и шапку, число на колокольчике обновится. */}
                <a href={`/notifications/${n.id}`} className="grid gap-0.5">
                  <span className="flex items-start gap-2">
                    <span
                      aria-label={n.unread ? "Не прочитано" : undefined}
                      className={cn(
                        "mt-1.5 size-2 shrink-0 rounded-full",
                        n.unread ? "bg-primary" : "bg-transparent",
                      )}
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 line-clamp-2",
                        n.unread ? "font-semibold" : "font-medium",
                      )}
                    >
                      {n.title}
                    </span>
                  </span>
                  {n.body ? (
                    <span className="line-clamp-2 pl-4 text-xs text-muted-foreground">
                      <RichLine text={n.body} links={false} />
                    </span>
                  ) : null}
                  <span className="pl-4 text-[11px] text-muted-foreground">
                    {n.category} · {ago(n.createdAt, now)}
                  </span>
                </a>
              </DropdownMenuItem>
            ))
          )}
        </div>
        <DropdownMenuSeparator />
        {unread ? (
          <DropdownMenuItem
            disabled={pending}
            onSelect={(e) => {
              e.preventDefault();
              start(async () => {
                await readAll();
                setItems((xs) => xs?.map((x) => ({ ...x, unread: false })) ?? xs);
                router.refresh();
              });
            }}
          >
            <CheckCheckIcon strokeWidth={1.75} />
            Отметить все прочитанными
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link href="/notifications">
            <BellIcon strokeWidth={1.75} />
            Все уведомления
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
