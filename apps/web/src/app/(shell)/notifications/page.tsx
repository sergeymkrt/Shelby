import { NOTIFICATION_CATEGORY_TITLE, type NotificationCategory } from "@shelby/core/site";
import { listNotifications } from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { BellIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { readAll } from "@/lib/notification-actions";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Уведомления" };

/** Фильтры А5: из ТЗ и «Служебные» (решено 2026-12-08). */
const FILTERS = [
  "all",
  "unread",
  "applications",
  "promotions",
  "absences",
  "discipline",
  "calendar",
  "system",
] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_TITLE: Record<Filter, string> = {
  all: "Все",
  unread: "Непрочитанные",
  applications: NOTIFICATION_CATEGORY_TITLE.applications,
  promotions: NOTIFICATION_CATEGORY_TITLE.promotions,
  absences: NOTIFICATION_CATEGORY_TITLE.absences,
  discipline: NOTIFICATION_CATEGORY_TITLE.discipline,
  calendar: NOTIFICATION_CATEGORY_TITLE.calendar,
  system: NOTIFICATION_CATEGORY_TITLE.system,
};

const PAGE_SIZE = 30;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** А5 «Уведомления»: свои уведомления с фильтрами, переход к объекту отмечает прочитанным. */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string | string[]; before?: string | string[] }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/notifications");
  if (!viewer.discordId) return <Denied page={page} signedIn={false} path={page.path} />;

  const params = await searchParams;
  const f = first(params.f);
  const filter: Filter = (FILTERS as readonly string[]).includes(f ?? "") ? (f as Filter) : "all";
  const before = Number(first(params.before)) || undefined;

  const rows = await listNotifications(getDb(), viewer.discordId, {
    unread: filter === "unread",
    category: filter === "all" || filter === "unread" ? undefined : (filter satisfies NotificationCategory),
    before,
    limit: PAGE_SIZE + 1,
  });
  const shown = rows.slice(0, PAGE_SIZE);
  const more = rows.length > PAGE_SIZE;
  const href = (to: Filter, b?: number) => {
    const q = new URLSearchParams();
    if (to !== "all") q.set("f", to);
    if (b) q.set("before", String(b));
    const s = q.toString();
    return s ? `/notifications?${s}` : "/notifications";
  };

  return (
    <>
      <PageHead
        title={page.title}
        lead="Решения по вашим заявлениям, кадровые изменения и напоминания. Напоминания можно отключить в профиле."
        actions={
          <form action={readAll}>
            <SubmitButton variant="secondary" size="sm">
              Отметить все прочитанными
            </SubmitButton>
          </form>
        }
      />

      <nav aria-label="Фильтр уведомлений" className="flex flex-wrap gap-2">
        {FILTERS.map((to) => (
          <Link
            key={to}
            href={href(to)}
            aria-current={to === filter ? "page" : undefined}
            className={`inline-flex h-8 items-center rounded-full border px-3 text-[13px] no-underline ${
              to === filter
                ? "border-primary/60 text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {FILTER_TITLE[to]}
          </Link>
        ))}
      </nav>

      {shown.length ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {shown.map((n) => {
            const unread = n.readAt === null;
            return (
              <li key={n.id}>
                {/* Обычная ссылка, не Link: переход перерисует и шапку, число на колокольчике обновится. */}
                <a
                  href={`/notifications/${n.id}`}
                  className={`grid gap-1 rounded-xl border bg-card px-5 py-4 text-foreground no-underline transition-colors hover:bg-accent ${
                    unread ? "border-primary/40" : ""
                  }`}
                >
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {unread ? (
                      <span aria-label="Не прочитано" className="size-2 shrink-0 rounded-full bg-primary" />
                    ) : null}
                    <span className={unread ? "font-semibold" : "font-medium"}>{n.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {NOTIFICATION_CATEGORY_TITLE[n.category as NotificationCategory] ?? n.category}
                      {n.reminder ? " · напоминание" : ""}
                    </span>
                    <span className="ml-auto font-mono text-xs text-muted-foreground">
                      {formatMsk(n.createdAt)}
                    </span>
                  </span>
                  {n.body ? (
                    <span className="text-sm whitespace-pre-line text-muted-foreground">
                      <RichLine text={n.body} links={false} />
                    </span>
                  ) : null}
                </a>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={<BellIcon strokeWidth={1.75} />} title="Уведомлений нет">
          {before
            ? "Раньше уведомлений нет."
            : filter === "unread"
              ? "Всё прочитано."
              : "Здесь появятся решения по вашим заявлениям, кадровые изменения и напоминания."}
        </EmptyState>
      )}

      <div className="flex gap-3">
        {before ? (
          <Link href={href(filter)} className="text-sm text-amber-300">
            К новым
          </Link>
        ) : null}
        {more ? (
          <Link href={href(filter, shown.at(-1)!.id)} className="text-sm text-amber-300">
            Раньше
          </Link>
        ) : null}
      </div>
    </>
  );
}
