import { canOpen, EMS_DEPARTMENTS, parseActionWeek } from "@shelby/core/site";
import { listHonor, listHonorWeeks } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { HonorCard } from "@/components/ratings/honor-card";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { listMemberDetails } from "@/lib/public-ems";
import { ratingRights } from "@/lib/ratings";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Доска почёта" };

const order = (d: string) => {
  const i = EMS_DEPARTMENTS.indexOf(d as (typeof EMS_DEPARTMENTS)[number]);
  return i < 0 ? 99 : i;
};

/**
 * В6 «Доска почёта»: лучший сотрудник недели каждого отдела — его выбирает куратор отдела из рейтинга
 * (Д7). Видна всем сотрудникам EMS; ?week= — неделя из архива.
 */
export default async function HonorPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/honor");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const db = getDb();
  const sp = await searchParams;
  const [weeks, rights] = await Promise.all([listHonorWeeks(db), ratingRights(viewer)]);
  const asked = parseActionWeek(sp.week)?.key;
  const weekKey = asked && weeks.includes(asked) ? asked : weeks[0];
  const rows = weekKey ? await listHonor(db, { weekKey }) : [];
  rows.sort((a, b) => order(a.department) - order(b.department));
  const avatars = await listMemberDetails(rows.map((h) => h.userId));
  const week = weekKey ? parseActionWeek(weekKey) : null;

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: page.title }]}
        title={page.title}
        lead="Лучший сотрудник недели в каждом отделе — его выбирает куратор отдела по рейтингу недели."
        actions={
          rights.honor.length ? (
            <Link href="/ems/work/ratings" className="text-sm text-amber-300 no-underline hover:underline">
              Выбрать победителя
            </Link>
          ) : undefined
        }
      />
      {week ? (
        <section className="grid gap-3" aria-labelledby="week-h">
          <h2 id="week-h" className="m-0 text-lg font-semibold">
            Неделя {formatMskDay(week.start)} — {formatMskDay(new Date(week.end.getTime() - 1))}
          </h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((h) => (
              <HonorCard
                key={h.id}
                h={h}
                avatarUrl={avatars.get(h.userId)?.avatarUrl ?? null}
                weekStart={week.start}
              />
            ))}
          </div>
        </section>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">На доске почёта пока никого нет.</p>
      )}
      {weeks.length > 1 ? (
        <section className="grid gap-2" aria-labelledby="archive-h">
          <h2 id="archive-h" className="m-0 text-lg font-semibold">
            Архив
          </h2>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0 text-sm">
            {weeks.map((k) => {
              const w = parseActionWeek(k);
              if (!w) return null;
              return (
                <li key={k}>
                  <Link
                    href={`/ems/honor?week=${k}`}
                    aria-current={k === weekKey ? "page" : undefined}
                    className={`block rounded-md border px-3 py-1.5 no-underline ${k === weekKey ? "bg-accent font-medium text-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
                  >
                    с {formatMskDay(w.start)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
