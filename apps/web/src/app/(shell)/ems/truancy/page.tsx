import {
  formatTruancyTime,
  parseTruancyPoints,
  truancyPhase,
  truancyPlannedEnd,
  truancyTimeRange,
} from "@shelby/core/site";
import {
  listMyTruancyChecks,
  listTruancyArchive,
  listTruancyBoard,
  listTruancyForReview,
  listTruancyRoutes,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { RichText } from "@/components/content/rich-text";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { liveValue } from "@/components/truancy/live-value";
import {
  BookingForm,
  LiveCheck,
  PhaseBadge,
  PointList,
  RouteAdd,
  RouteEdit,
  RulesForm,
} from "@/components/truancy/truancy-forms";
import { absenceProfile } from "@/lib/absences";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { textChannels } from "@/lib/psid-checks";
import { canDecideTruancy, currentTruancyRules, truancyRights } from "@/lib/truancy";
import {
  bookTruancy,
  cancelTruancy,
  deleteTruancyRouteAction,
  saveTruancyRouteAction,
  saveTruancyRules,
  submitTruancy,
} from "@/lib/truancy-actions";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Проверка на прогулы" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const LINK = "text-amber-300 no-underline hover:underline";

/**
 * Проверка на прогулы | HAD: свои проверки (бронь → проведение → отчёт), бронирование, занятость маршрутов,
 * отчёты на рассмотрении, архив; куратору HAD и руководству — маршруты и настройки.
 */
export default async function TruancyPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/truancy");
  const me = viewer.discordId;
  const rights = await truancyRights(viewer);
  if (!me || !rights.view)
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт отделу HAD и руководству."
      />
    );
  const db = getDb();
  const now = new Date();
  const [{ version, rules }, routes, mine, board, review, archive, profile] = await Promise.all([
    currentTruancyRules(),
    listTruancyRoutes(db),
    listMyTruancyChecks(db, me, now),
    listTruancyBoard(db, now),
    listTruancyForReview(db),
    listTruancyArchive(db, now),
    absenceProfile(viewer),
  ]);
  const live = mine.filter((c) => c.status === "booked" || c.status === "rejected");
  const reviewable = (
    await Promise.all(review.map(async (c) => ((await canDecideTruancy(viewer, c, "approve")) ? c : null)))
  ).filter((c) => c !== null);
  const upcoming = board.filter((c) => c.status === "booked" && truancyPhase(c, now) !== "overdue");
  const routeOptions = routes.map((r) => ({
    id: r.id,
    number: r.number,
    points: parseTruancyPoints(r.points),
  }));
  const channels = rights.configure ? await textChannels() : [];

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { href: "/ems/had", label: "HAD" }, { label: page.title }]}
        title={page.title}
        lead="Бронь маршрута, проведение проверки и отчёт. Время — МСК."
      />
      {rules.note ? <RichText text={rules.note} className="text-muted-foreground" /> : null}

      {live.length ? (
        <section className={card}>
          <h2 className={h2}>Мои проверки</h2>
          <ul className="m-0 grid list-none gap-4 p-0">
            {live
              .slice()
              .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
              .map((c) => (
                <li key={c.id} className="grid gap-2 border-t pt-4 first:border-t-0 first:pt-0">
                  <LiveCheck
                    check={liveValue(c)}
                    cancel={cancelTruancy.bind(null, c.id)}
                    submit={submitTruancy.bind(null, c.id)}
                  />
                  <Link href={`/ems/truancy/${c.id}`} className={`${LINK} text-sm`}>
                    Карточка проверки №{c.id}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ) : null}

      {rights.book ? (
        <section className={card}>
          <h2 className={h2}>Забронировать маршрут</h2>
          <BookingForm
            routes={routeOptions}
            name={profile?.subjectName ?? "—"}
            staticId={profile?.staticId ?? null}
            book={bookTruancy}
          />
        </section>
      ) : null}

      <section className={card}>
        <h2 className={h2}>Брони на ближайшие 2 часа</h2>
        {upcoming.length ? (
          <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
            {upcoming.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-mono">
                  {truancyTimeRange(c.startsAt, truancyPlannedEnd(c.startsAt))}
                </span>
                <span className="font-semibold">№{c.routeNumber}</span>
                <span>{c.authorName}</span>
                <PhaseBadge phase={truancyPhase(c, now)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Броней нет — все маршруты свободны.</p>
        )}
      </section>

      {reviewable.length ? (
        <section className={card}>
          <h2 className={h2}>Ждут рассмотрения</h2>
          <ul className="m-0 grid list-none gap-2 p-0 text-sm">
            {reviewable.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline gap-x-3">
                <Link href={`/ems/truancy/${c.id}`} className={LINK}>
                  №{c.id}
                </Link>
                <span className="font-semibold">Маршрут №{c.routeNumber}</span>
                <span>{c.authorName}</span>
                <span className="font-mono text-muted-foreground">
                  {formatMskDay(c.startsAt).slice(0, 5)}{" "}
                  {truancyTimeRange(c.startsAt, c.finishedAt ?? c.startsAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={card}>
        <h2 className={h2}>Архив проверок</h2>
        {archive.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1.5 pr-3 font-medium">№</th>
                  <th className="py-1.5 pr-3 font-medium">Дата</th>
                  <th className="py-1.5 pr-3 font-medium">Время</th>
                  <th className="py-1.5 pr-3 font-medium">Маршрут</th>
                  <th className="py-1.5 pr-3 font-medium">Сотрудник</th>
                  <th className="py-1.5 font-medium">Статус</th>
                </tr>
              </thead>
              <tbody>
                {archive.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="py-1.5 pr-3">
                      <Link href={`/ems/truancy/${c.id}`} className={LINK}>
                        {c.id}
                      </Link>
                    </td>
                    <td className="py-1.5 pr-3 font-mono">{formatMskDay(c.startsAt).slice(0, 5)}</td>
                    <td className="py-1.5 pr-3 font-mono">
                      {formatTruancyTime(c.startsAt)}–
                      {formatTruancyTime(c.finishedAt ?? truancyPlannedEnd(c.startsAt))}
                    </td>
                    <td className="py-1.5 pr-3">№{c.routeNumber}</td>
                    <td className="py-1.5 pr-3">
                      {c.authorName}
                      {c.authorStatic ? (
                        <span className="text-muted-foreground"> · {c.authorStatic}</span>
                      ) : null}
                    </td>
                    <td className="py-1.5">
                      <PhaseBadge phase={truancyPhase(c, now)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Завершённых проверок пока нет.</p>
        )}
      </section>

      {rights.configure ? (
        <section className={card}>
          <h2 className={h2}>Маршруты</h2>
          {routes.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {routeOptions.map((r) => (
                <li key={r.id} className="rounded-lg border bg-muted px-4 py-3">
                  <RouteEdit
                    initial={r}
                    save={saveTruancyRouteAction.bind(null, r.id)}
                    remove={deleteTruancyRouteAction.bind(null, r.id)}
                  >
                    <span className="font-semibold">Маршрут №{r.number}</span>
                    <PointList points={r.points} />
                  </RouteEdit>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Маршрутов нет: добавьте первый.</p>
          )}
          <RouteAdd save={saveTruancyRouteAction.bind(null, null)} />
        </section>
      ) : null}

      {rights.configure ? (
        <section className={card}>
          <h2 className={h2}>Настройки</h2>
          {!rules.article ? (
            <p className="m-0 text-sm text-ems-foreground">
              Статья устава за прогул не задана: проекты выговора уйдут без статьи.
            </p>
          ) : null}
          <RulesForm initial={rules} channels={channels} save={saveTruancyRules.bind(null, version)} />
        </section>
      ) : null}
    </>
  );
}
