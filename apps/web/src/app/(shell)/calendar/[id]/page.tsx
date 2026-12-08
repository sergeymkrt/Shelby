import {
  CALENDAR_REMINDER_TITLE,
  CALENDAR_STATUS_TITLE,
  type CalendarScope,
  type CalendarStatus,
  nextOccurrence,
  toMskLocal,
  WEEKDAY_FULL,
} from "@shelby/core/site";
import { getCalendarEvent, listCalendarRsvps, myCalendarReminders } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CancelEventButton,
  DecisionForm,
  EventForm,
  ReminderForm,
  RsvpButton,
} from "@/components/calendar/event-forms";
import { PageHead } from "@/components/shell/page-head";
import { calendarAccess, calendarOptions, scopeLabel } from "@/lib/calendar";
import {
  cancelCalendar,
  decideCalendar,
  remindCalendar,
  rsvpCalendar,
  saveCalendarEvent,
} from "@/lib/calendar-actions";
import { getDb } from "@/lib/db";
import { formatMsk, formatMskDay, formatMskTime } from "@/lib/format";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Событие" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const DAY_MS = 24 * 3_600_000;

/** Карточка события календаря: время, повтор, место, видимость; «Пойду», напоминания, согласование, правка. */
export default async function CalendarEventPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const viewer = await getViewer();
  const db = getDb();
  const e = await getCalendarEvent(db, id);
  if (!e) notFound();
  const access = await calendarAccess(viewer, e);
  if (!access.view) notFound();
  const me = viewer.discordId;
  const now = new Date();
  const [rsvps, reminders, { options }] = await Promise.all([
    access.attendees || access.rsvp ? listCalendarRsvps(db, id) : [],
    me && access.remind ? myCalendarReminders(db, me, [id]) : new Map<number, number[]>(),
    access.edit ? calendarOptions(viewer) : { options: [] },
  ]);
  const next = e.status === "published" || e.status === "pending" ? nextOccurrence(e, now) : null;
  const sameDay =
    e.endsAt.getTime() - e.startsAt.getTime() < DAY_MS && formatMskDay(e.startsAt) === formatMskDay(e.endsAt);
  const when = sameDay
    ? `${formatMskDay(e.startsAt)}, ${formatMskTime(e.startsAt)}–${formatMskTime(e.endsAt)}`
    : `${formatMsk(e.startsAt)} — ${formatMsk(e.endsAt)}`;
  const weekday = WEEKDAY_FULL[((new Date(e.startsAt.getTime() + 3 * 3_600_000).getUTCDay() + 6) % 7) + 1];
  const repeat = e.repeatWeekly
    ? `Каждую неделю: ${weekday?.toLowerCase()}, ${formatMskTime(e.startsAt)}${e.repeatUntil ? ` — до ${formatMskDay(e.repeatUntil)}` : ""}`
    : null;
  const mayPublish = !!options.find((o) => o.scope === e.scope && (o.department ?? "") === e.department)
    ?.publish;
  // Выбор видимости при правке: текущая — даже если её нет среди доступных.
  const formOptions =
    !access.own && e.scope === "personal"
      ? [{ scope: e.scope as CalendarScope, department: null, publish: true }]
      : options.some((o) => o.scope === e.scope && (o.department ?? "") === e.department)
        ? options
        : [{ scope: e.scope as CalendarScope, department: e.department || null, publish: false }, ...options];

  return (
    <>
      <PageHead
        crumbs={[{ href: "/calendar", label: "Календарь" }, { label: e.title }]}
        overline={scopeLabel(e)}
        title={e.title}
        lead={
          <>
            {when}
            {e.location ? ` · ${e.location}` : ""}
          </>
        }
      />

      <section className={card}>
        <dl className="m-0 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
          {repeat ? (
            <>
              <dt className="text-muted-foreground">Повтор</dt>
              <dd className="m-0">{repeat}</dd>
            </>
          ) : null}
          {next && e.repeatWeekly ? (
            <>
              <dt className="text-muted-foreground">Ближайший раз</dt>
              <dd className="m-0 font-mono">{formatMsk(next.start)}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">Кому видно</dt>
          <dd className="m-0">{scopeLabel(e)}</dd>
          <dt className="text-muted-foreground">Автор</dt>
          <dd className="m-0">{e.authorName}</dd>
          {e.status !== "published" ? (
            <>
              <dt className="text-muted-foreground">Статус</dt>
              <dd className={e.status === "pending" ? "m-0 text-info" : "m-0 text-ems-foreground"}>
                {CALENDAR_STATUS_TITLE[e.status as CalendarStatus]}
                {e.decisionComment ? ` — ${e.decisionComment}` : ""}
              </dd>
            </>
          ) : null}
        </dl>
        {e.description ? <RichText text={e.description} /> : null}
        {access.rsvp ? <RsvpButton going={access.going} submit={rsvpCalendar.bind(null, id)} /> : null}
      </section>

      {access.remind ? (
        <section className={card}>
          <h2 className={h2}>Напомнить</h2>
          <p className="m-0 text-sm text-muted-foreground">
            На сайте и в личные сообщения Discord — перед каждым разом события. Отключить все напоминания
            календаря —{" "}
            <Link href="/profile" className="text-amber-300 no-underline hover:underline">
              в профиле
            </Link>
            .
          </p>
          <ReminderForm initial={reminders.get(id) ?? []} submit={remindCalendar.bind(null, id)} />
        </section>
      ) : null}

      {access.decide ? (
        <section className={card}>
          <h2 className={h2}>Согласование</h2>
          <p className="m-0 text-sm text-muted-foreground">
            После согласования событие увидят: {scopeLabel(e).toLowerCase()}. Автор получит уведомление.
          </p>
          <DecisionForm submit={decideCalendar.bind(null, id)} />
        </section>
      ) : null}

      {access.attendees && e.scope !== "personal" ? (
        <section className={card}>
          <h2 className={h2}>Пойдут ({rsvps.length})</h2>
          {rsvps.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm">
              {rsvps.map((r) => (
                <li key={r.userId}>{r.userName}</li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Пока никто не отметился.</p>
          )}
        </section>
      ) : null}

      {access.edit ? (
        <details className={card}>
          <summary className="cursor-pointer font-display text-lg font-semibold">Изменить</summary>
          {access.own && e.scope !== "personal" && !mayPublish ? (
            <p className="m-0 text-sm text-muted-foreground">
              После правки событие снова уйдёт на согласование.
            </p>
          ) : null}
          <EventForm
            options={formOptions}
            submit={saveCalendarEvent.bind(null, id)}
            initial={{
              title: e.title,
              description: e.description,
              location: e.location,
              startsAt: toMskLocal(e.startsAt),
              endsAt: toMskLocal(e.endsAt),
              scope: e.scope as CalendarScope,
              department: e.department || null,
              repeatWeekly: e.repeatWeekly,
              repeatUntil: e.repeatUntil ? toMskLocal(e.repeatUntil).slice(0, 10) : "",
            }}
          />
          <div>
            <CancelEventButton cancel={cancelCalendar.bind(null, id)} />
          </div>
        </details>
      ) : null}
      {reminders.size === 0 && !access.remind && access.rsvp && !access.going ? (
        <p className="m-0 text-sm text-muted-foreground">
          Отметьте «Пойду», чтобы поставить напоминание ({Object.values(CALENDAR_REMINDER_TITLE).join(", ")}).
        </p>
      ) : null}
    </>
  );
}
