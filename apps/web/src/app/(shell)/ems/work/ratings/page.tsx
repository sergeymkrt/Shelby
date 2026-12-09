import {
  actionWeek,
  canOpen,
  type EmsDepartment,
  hasWeekly,
  isEmsDepartment,
  parseActionWeek,
  shiftActionWeek,
} from "@shelby/core/site";
import { listHonor } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { HonorCard } from "@/components/ratings/honor-card";
import { HonorForm } from "@/components/ratings/honor-form";
import { PremiumPanel } from "@/components/ratings/premium-panel";
import { RatingTable } from "@/components/ratings/rating-table";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk, formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { listMemberDetails } from "@/lib/public-ems";
import { honorOpen, honorRows, premiumsOf, ratingRights, weekRatings } from "@/lib/ratings";
import { canSeeReports } from "@/lib/reports";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Рейтинги и премии" };

/**
 * Д7: рейтинг отдела за неделю по принятым недельникам, выбор на доску почёта (куратор отдела),
 * премии недели (руководство): места, автосписок, ничьи, исключения, утверждение и строки для выплаты.
 */
export default async function RatingsPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; dept?: string }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/ratings");
  const denied = <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  if (!canOpen(viewer.access, page.audience) || !viewer.actor) return denied;
  const rights = await ratingRights(viewer);
  if (!rights.view.length && !rights.premiums) return denied;

  const sp = await searchParams;
  const now = new Date();
  const current = actionWeek(now);
  const week = parseActionWeek(sp.week) ?? current;
  const prev = shiftActionWeek(week, -1);
  const next = shiftActionWeek(week, 1);
  const last = new Date(week.end.getTime() - 1);

  const [ratings, reports, premiums, honor] = await Promise.all([
    weekRatings(week),
    canSeeReports(viewer),
    rights.premiums ? premiumsOf(week) : null,
    listHonor(getDb(), { weekKey: week.key }),
  ]);
  // Без выбора — свой отдел, иначе первый, где есть сотрудники (а не пустой PM у руководства).
  const own = rights.view.find((d) => viewer.actor!.departments.has(d));
  const dept: EmsDepartment | undefined =
    isEmsDepartment(sp.dept) && rights.view.includes(sp.dept)
      ? sp.dept
      : (own ?? rights.view.find((d) => ratings.get(d)?.length) ?? rights.view[0]);
  const href = (w: { key: string }, d = dept) => `/ems/work/ratings?week=${w.key}${d ? `&dept=${d}` : ""}`;
  const rows = dept ? (ratings.get(dept) ?? []) : [];
  const chosen = dept ? honor.find((h) => h.department === dept) : undefined;
  const avatar = chosen ? (await listMemberDetails([chosen.userId])).get(chosen.userId)?.avatarUrl : null;
  const canHonor = !!dept && rights.honor.includes(dept);
  const open = honorOpen(week, now);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: page.title }]}
        title={page.title}
        lead="Рейтинг отдела за неделю (ПН–ВС, МСК) — по принятым недельникам: баллы — засчитанные доказательства с весом вопроса, действия — их число. Равные баллы делят место; без принятого недельника — 0 баллов и без места."
      />
      <nav className="flex flex-wrap items-center gap-3 text-sm" aria-label="Неделя">
        <Link href={href(prev)} className="no-underline hover:underline">
          ← Прошлая
        </Link>
        <span className="font-medium">
          {formatMskDay(week.start)} — {formatMskDay(last)}
          {week.key === current.key ? " · эта неделя" : ""}
        </span>
        {week.start < current.start ? (
          <Link href={href(next)} className="no-underline hover:underline">
            Следующая →
          </Link>
        ) : null}
      </nav>
      {rights.view.length > 1 ? (
        <nav className="flex flex-wrap gap-2 text-sm" aria-label="Отдел">
          {rights.view.map((d) => (
            <Link
              key={d}
              href={href(week, d)}
              aria-current={d === dept ? "page" : undefined}
              className={`rounded-md border px-3 py-1.5 no-underline ${d === dept ? "bg-accent font-medium text-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
            >
              {d}
            </Link>
          ))}
        </nav>
      ) : null}

      {dept ? (
        <section className="grid gap-3" aria-labelledby="rating-h">
          <h2 id="rating-h" className="m-0 text-lg font-semibold">
            Рейтинг {dept}
          </h2>
          {hasWeekly(dept) ? (
            <RatingTable rows={rows} reports={reports} />
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              У {dept} нет недельника, рейтинг не считается.
            </p>
          )}
        </section>
      ) : null}

      {dept && (chosen || canHonor) ? (
        <section className="grid gap-3" aria-labelledby="honor-h">
          <h2 id="honor-h" className="m-0 text-lg font-semibold">
            Доска почёта {dept}
          </h2>
          {chosen ? (
            <div className="max-w-xl">
              <HonorCard h={chosen} avatarUrl={avatar ?? null} weekStart={week.start} />
            </div>
          ) : null}
          {canHonor ? (
            open ? (
              <HonorForm
                key={`${week.key}-${dept}-${chosen?.updatedAt.getTime() ?? 0}`}
                weekKey={week.key}
                department={dept}
                candidates={honorRows(dept, rows).map((r) => ({
                  userId: r.userId,
                  name: r.name,
                  place: r.place,
                }))}
                current={
                  chosen
                    ? { userId: chosen.userId, description: chosen.description, photo: chosen.photo }
                    : null
                }
              />
            ) : (
              <p className="m-0 text-sm text-muted-foreground">
                {now < week.end
                  ? "Победителя недели выбирают после её конца — до конца следующей недели."
                  : "Срок выбора за эту неделю прошёл."}
              </p>
            )
          ) : null}
        </section>
      ) : null}

      {premiums ? (
        <section className="grid gap-3" aria-labelledby="premium-h">
          <h2 id="premium-h" className="m-0 text-lg font-semibold">
            Премии недели
          </h2>
          <p className="m-0 text-sm text-muted-foreground">
            Руководство — всегда; HighStaff — если недельник принят или первое место в отделе на прошлой
            неделе; остальные — лучшие по рейтингу отдела в пределах мест. Ничью на границе решает
            руководство.
            {premiums.status === "approved" && premiums.approvedAt
              ? ` Утверждено ${formatMsk(premiums.approvedAt)}.`
              : ""}
          </p>
          <PremiumPanel
            data={{
              weekKey: week.key,
              places: premiums.places,
              status: premiums.status,
              approvedLines: premiums.approvedLines,
              rows: premiums.rows,
              ties: premiums.ties,
              overrides: premiums.overrides,
              staff: premiums.staff,
            }}
          />
        </section>
      ) : null}
    </>
  );
}
