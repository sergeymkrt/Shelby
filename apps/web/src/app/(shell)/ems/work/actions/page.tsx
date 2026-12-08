import { actionWeek, canOpen, parseActionWeek, shiftActionWeek } from "@shelby/core/site";
import { getEmsMemberNames } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionCounts, ActionList } from "@/components/actions/action-list";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { actionsOfWeek, canSeeActionsOf } from "@/lib/ems-actions";
import { formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Мои служебные действия" };

/**
 * «Мои служебные действия для недельника» (Д2, §9.6): журнал за неделю ПН–ВС МСК — проверки отчётов
 * и заявок, изменённые решения, выданные и изменённые ранги. Руководство смотрит чужой журнал (?who=).
 */
export default async function ActionsPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; who?: string }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/actions");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const sp = await searchParams;
  const who = sp.who && /^\d{1,20}$/.test(sp.who) ? sp.who : viewer.discordId;
  if (!canSeeActionsOf(viewer, who))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const current = actionWeek(new Date());
  const week = parseActionWeek(sp.week) ?? current;
  const { rows, names } = await actionsOfWeek(who, week);
  const own = who === viewer.discordId;
  const whoName = own ? null : ((await getEmsMemberNames(getDb(), [who])).get(who) ?? who);
  const href = (w: { key: string }) => `/ems/work/actions?week=${w.key}${own ? "" : `&who=${who}`}`;
  const prev = shiftActionWeek(week, -1);
  const next = shiftActionWeek(week, 1);
  const last = new Date(week.end.getTime() - 1);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={own ? page.title : `Служебные действия: ${whoName}`}
        lead="Проверки отчётов и заявок, изменённые решения, выданные и изменённые ранги — сайт записывает их сам. Недельник показывает проверяющему действия за свою неделю."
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
      <section className="grid gap-4">
        <ActionCounts rows={rows} />
        <ActionList rows={rows} names={names} empty="За эту неделю служебных действий нет." />
      </section>
    </>
  );
}
