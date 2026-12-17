import {
  CALENDAR_KIND_TITLE,
  EMS_ENABLED,
  CALENDAR_KINDS,
  CALENDAR_STATUS_TITLE,
  CALENDAR_VIEW_TITLE,
  CALENDAR_VIEWS,
  type CalendarStatus,
  type CalendarView,
  calendarRange,
  canOpen,
  isCalendarKind,
  isCalendarView,
  mskDateKey,
  parseMskDate,
  shiftAnchor,
} from "@shelby/core/site";
import { calendarEventLink, listMyCalendarProposals, listPendingCalendarEvents } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarGrid, KIND_BAR } from "@/components/calendar/calendar-grid";
import { EventForm } from "@/components/calendar/event-forms";
import { DeadlineList, UpcomingList } from "@/components/calendar/upcoming";
import { Denied } from "@/components/denied";
import { FilterFold } from "@/components/filter-fold";
import { PageHead } from "@/components/shell/page-head";
import {
  type CalendarSource,
  calendarAccess,
  calendarItems,
  calendarOptions,
  deadlinesOf,
  scopeLabel,
  upcomingOf,
} from "@/lib/calendar";
import { saveCalendarEvent } from "@/lib/calendar-actions";
import { getDb } from "@/lib/db";
import { formatMsk, formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Календарь" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const link = "text-amber-300 no-underline hover:underline";
const DAY_MS = 24 * 3_600_000;
const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

const SOURCES: { value: CalendarSource | "all"; label: string }[] = [
  { value: "all", label: "Все" },
  ...(EMS_ENABLED
    ? [
        { value: "ems" as const, label: "EMS" },
        { value: "dept" as const, label: "Мой отдел" },
      ]
    : []),
  { value: "shelby", label: "Shelby" },
  { value: "personal", label: "Личные" },
];
/** EMS выключен (`EMS_ENABLED`): автоматических записей EMS нет, в фильтре только события и игры. */
const KINDS = EMS_ENABLED ? CALENDAR_KINDS : CALENDAR_KINDS.filter((k) => k === "event" || k === "game");

type Search = { view?: string; d?: string; src?: string; t?: string };

/**
 * А2 «Общий календарь»: месяц, неделя или день по МСК; фильтры EMS / Мой отдел / Личные и вид записи;
 * ближайшие события, мои сроки, согласование предложенных событий, создание события. Гостю — только
 * открытые события. Семейные события (Shelby) появятся с разделом семьи.
 */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/calendar");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const q = await searchParams;
  const now = new Date();
  const view: CalendarView = isCalendarView(q.view) ? q.view : "month";
  const anchor = parseMskDate(q.d) ?? now;
  const src = SOURCES.some((s) => s.value === q.src) ? (q.src as CalendarSource | "all") : "all";
  const kind = isCalendarKind(q.t) ? q.t : null;
  const href = (p: Partial<{ view: CalendarView; d: string; src: string; t: string | null }>) => {
    const next = { view, d: q.d ?? null, src, t: kind, ...p };
    const s = new URLSearchParams();
    if (next.view !== "month") s.set("view", next.view);
    if (next.d) s.set("d", next.d);
    if (next.src !== "all") s.set("src", next.src);
    if (next.t) s.set("t", next.t);
    const qs = s.toString();
    return qs ? `/calendar?${qs}` : "/calendar";
  };

  const { from, to, days } = calendarRange(view, anchor);
  const me = viewer.discordId;
  const db = getDb();
  const [all, soon, { signedIn, options }, pending, mine] = await Promise.all([
    calendarItems(viewer, from, to),
    calendarItems(viewer, now, new Date(now.getTime() + 14 * DAY_MS)),
    calendarOptions(viewer),
    me ? listPendingCalendarEvents(db) : [],
    me ? listMyCalendarProposals(db, me) : [],
  ]);
  const items = all.filter((i) => (src === "all" || i.source === src) && (!kind || i.kind === kind));
  const toDecide = [];
  for (const e of pending)
    if (e.authorId !== me && (await calendarAccess(viewer, e)).decide) toDecide.push(e);
  const upcoming = upcomingOf(soon, now);
  const deadlines = deadlinesOf(soon, now).slice(0, 8);

  const anchorKey = mskDateKey(anchor);
  const month = anchorKey.slice(0, 7);
  const period =
    view === "month"
      ? `${MONTHS[Number(anchorKey.slice(5, 7)) - 1]} ${anchorKey.slice(0, 4)}`
      : view === "week"
        ? `${formatMskDay(from).slice(0, 5)} – ${formatMskDay(new Date(to.getTime() - 1))}`
        : formatMskDay(from);
  const chip = (active: boolean) =>
    cn(
      "shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap no-underline",
      active ? "border-primary bg-glow text-foreground" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <>
      <PageHead
        title={page.title}
        lead="Служебные и личные события, сроки и проверки. Время — МСК."
        actions={
          options.length ? (
            <a href="#new" className={link}>
              + Создать событие
            </a>
          ) : null
        }
      />

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Период" className="flex gap-1.5">
            {CALENDAR_VIEWS.map((v) => (
              <Link
                key={v}
                href={href({ view: v })}
                role="tab"
                aria-selected={v === view}
                className={chip(v === view)}
              >
                {CALENDAR_VIEW_TITLE[v]}
              </Link>
            ))}
          </div>
          <div className="flex items-center gap-3 text-sm">
            <Link href={href({ d: mskDateKey(shiftAnchor(view, anchor, -1)) })} className={link}>
              ← Раньше
            </Link>
            <span className="font-display font-semibold">{period}</span>
            <Link href={href({ d: mskDateKey(shiftAnchor(view, anchor, 1)) })} className={link}>
              Позже →
            </Link>
            {q.d ? (
              <Link
                href={href({ d: "" })}
                className="text-muted-foreground no-underline hover:text-foreground"
              >
                Сегодня
              </Link>
            ) : null}
          </div>
        </div>
        {signedIn && (viewer.actor?.employee || viewer.access.family || viewer.access.familyLead) ? (
          <FilterFold active={(src === "all" ? 0 : 1) + (kind ? 1 : 0)}>
            <div className="flex flex-wrap gap-1.5" aria-label="Чьи события">
              {SOURCES.map((s) => (
                <Link key={s.value} href={href({ src: s.value })} className={chip(s.value === src)}>
                  {s.label}
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5" aria-label="Вид записи">
              <Link href={href({ t: null })} className={chip(!kind)}>
                Все виды
              </Link>
              {KINDS.map((k) => (
                <Link
                  key={k}
                  href={href({ t: k })}
                  className={cn(chip(k === kind), "border-l-2", KIND_BAR[k])}
                >
                  {CALENDAR_KIND_TITLE[k]}
                </Link>
              ))}
            </div>
          </FilterFold>
        ) : null}
        <CalendarGrid
          view={view}
          days={days}
          items={items}
          now={now}
          month={month}
          dayHref={(d) => href({ view: "day", d })}
        />
        {!signedIn ? (
          <p className="m-0 text-sm text-muted-foreground">
            Гостям видны только открытые события. Сотрудник EMS после входа видит события EMS и добавляет
            свои.
          </p>
        ) : null}
      </section>

      {signedIn ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className={card}>
            <h2 className={h2}>Ближайшие события</h2>
            <UpcomingList items={upcoming} empty="На неделю вперёд событий нет." />
          </section>
          <section className={card}>
            <h2 className={h2}>Мои сроки</h2>
            <DeadlineList items={deadlines} empty="Сроков на две недели вперёд нет." />
            <p className="m-0 text-xs text-muted-foreground">
              Напоминания о событии ставятся на его странице. Отключить напоминания календаря на сайте или в
              Discord —{" "}
              <Link href="/profile" className={link}>
                в профиле
              </Link>
              .
            </p>
          </section>
        </div>
      ) : null}

      {toDecide.length ? (
        <section className={card}>
          <h2 className={h2}>На согласовании ({toDecide.length})</h2>
          <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
            {toDecide.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3">
                <Link href={calendarEventLink(e.id)} className={link}>
                  {e.title}
                </Link>
                <span>{e.authorName}</span>
                <span className="text-muted-foreground">{scopeLabel(e)}</span>
                <span className="font-mono text-muted-foreground">{formatMsk(e.startsAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {mine.length ? (
        <section className={card}>
          <h2 className={h2}>Мои предложения</h2>
          <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
            {mine.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3">
                <Link href={calendarEventLink(e.id)} className={link}>
                  {e.title}
                </Link>
                <span className="text-muted-foreground">{scopeLabel(e)}</span>
                <span className={e.status === "rejected" ? "text-ems-foreground" : "text-info"}>
                  {CALENDAR_STATUS_TITLE[e.status as CalendarStatus]}
                </span>
                {e.decisionComment ? (
                  <span className="text-muted-foreground">
                    <RichLine text={e.decisionComment} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {options.length ? (
        <section id="new" className={cn(card, "scroll-mt-20")}>
          <h2 className={h2}>Создать событие</h2>
          <EventForm options={options} submit={saveCalendarEvent.bind(null, null)} openAfterCreate />
        </section>
      ) : null}
    </>
  );
}
