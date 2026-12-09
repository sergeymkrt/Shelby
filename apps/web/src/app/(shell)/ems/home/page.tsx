import { canOpen, EMS_DEPARTMENTS, parseActionWeek, personalTools } from "@shelby/core/site";
import { countMyEmsSubmissions, latestHonor, listEmsRankHistory, listOpenEmsDuties } from "@shelby/db/site";
import { ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { DeadlineList, UpcomingList } from "@/components/calendar/upcoming";
import { OnDutyBoard } from "@/components/duty/on-duty";
import { canStopDuty } from "@/lib/duty";
import { HomeBoard, type HomeBoardBlock } from "@/components/ems-home/home-board";
import { HomeActions, homeActions } from "@/components/ems-home/home-actions";
import { HomeLinks } from "@/components/ems-home/home-links";
import { TodoPanel } from "@/components/ems-home/todo-panel";
import { HonorCard } from "@/components/ratings/honor-card";
import { PageHead } from "@/components/shell/page-head";
import { calendarItems, deadlinesOf, upcomingOf } from "@/lib/calendar";
import { closedPages } from "@/lib/closed-pages";
import { getDb } from "@/lib/db";
import { examSignupDepartments } from "@/lib/exams";
import { formatMskDay } from "@/lib/format";
import { getHomeLayout, homeBlocks, positionTitles } from "@/lib/home";
import { attentionGroups, canSeeManagement } from "@/lib/management";
import { pageByPath } from "@/lib/pages";
import { listMemberDetails } from "@/lib/public-ems";
import { myPromotion } from "@/lib/ranks";
import { myReviewTodo, ownTodo } from "@/lib/todo";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Главная EMS" };

function Widget({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group grid content-start gap-2 rounded-lg border bg-muted p-4 text-foreground no-underline hover:border-primary/50"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="eyebrow text-[11px] text-muted-foreground">{title}</span>
        <ArrowRightIcon aria-hidden className="size-4 text-muted-foreground group-hover:text-primary" />
      </span>
      {children}
    </Link>
  );
}

/**
 * В1 «Главная EMS»: приветствие с данными сервера; «Ждёт вас» — дела человека; личные виджеты; ролевые блоки в порядке ТЗ, которые
 * человек переставляет и сворачивает; кто сейчас дежурит — по больницам (Д9); ближайшие события и мои
 * сроки (А2); победитель последней недели на доске почёта своего отдела (В6).
 */
export default async function EmsHomePage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/home");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const db = getDb();
  const now = new Date();
  const departments = EMS_DEPARTMENTS.filter((d) => viewer.actor?.departments.has(d));
  const [promotion, counts, history, layout, onDuty, soon, honors, review, signup, closed] =
    await Promise.all([
      myPromotion(viewer),
      countMyEmsSubmissions(db, viewer.discordId),
      listEmsRankHistory(db, viewer.discordId),
      getHomeLayout(viewer),
      listOpenEmsDuties(db),
      calendarItems(viewer, now, new Date(now.getTime() + 14 * 86_400_000)),
      Promise.all(departments.map((d) => latestHonor(db, d))),
      myReviewTodo(),
      examSignupDepartments(viewer),
      closedPages(viewer),
    ]);
  const todo = [...(await ownTodo(viewer, promotion.weekly, now)), ...review];
  // Руководству — и то, что решают другие: премии, просрочки, зависшие брони.
  const attention = (await canSeeManagement(viewer)) ? await attentionGroups(viewer, todo, now) : [];
  const winners = honors.filter((h) => h !== null);
  const avatars = await listMemberDetails(winners.map((h) => h.userId));
  const m = viewer.member;
  const name = m?.firstName
    ? [m.firstName, m.lastName].filter(Boolean).join(" ")
    : (viewer.profile?.nick ?? "");
  const positions = positionTitles(viewer);
  const { rank, choices } = promotion;
  const tools = viewer.actor ? personalTools(viewer.actor, rank) : null;
  const actions = homeActions(
    tools && {
      ...tools,
      exams: tools.exams && signup.length > 0,
      weekly: tools.weekly && promotion.weekly.some((x) => x.form),
    },
    viewer.access,
    closed,
  );
  const open = (counts.get("pending") ?? 0) + (counts.get("taken") ?? 0);
  const revision = counts.get("revision") ?? 0;
  const lastUp = history.find((h) => h.rankFrom !== null && h.rankTo > h.rankFrom);
  const next = choices[0];
  const facts = [
    m?.staticId ? `Static ${m.staticId}` : null,
    departments.length ? departments.join(", ") : null,
    rank !== null ? `${rank} ранг` : null,
    ...positions,
  ].filter(Boolean);

  const rankHint =
    rank === null
      ? "Ранг выдаёт старший состав."
      : rank >= 10 && positions.length
        ? positions.join(", ")
        : next?.to
          ? next.form
            ? "Можно подать отчёт на повышение"
            : "Форму отчёта ещё не создали"
          : (next?.blocked ?? "");

  const widgets = (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {tools?.chief ? null : (
        <Widget title="Мой ранг" href="/ems/me/rank">
          {rank === null ? (
            <span className="text-[15px]">Ранг ещё не выдан</span>
          ) : (
            <span className="font-display text-2xl font-semibold">
              {rank}
              {next?.to ? <span className="text-primary"> → {next.to}</span> : null}
            </span>
          )}
          <span className="text-sm text-muted-foreground">{rankHint}</span>
        </Widget>
      )}
      <Widget title="Мои заявления" href="/ems/me/applications">
        <span className="font-display text-2xl font-semibold">{open}</span>
        <span className="text-sm text-muted-foreground">
          ожидают и на рассмотрении{revision ? ` · ${revision} на доработке` : ""}
        </span>
      </Widget>
      {tools?.chief ? null : (
        <Widget title="Последнее повышение" href="/ems/me/rank">
          {lastUp ? (
            <>
              <span className="font-display text-2xl font-semibold">
                {lastUp.rankFrom} → {lastUp.rankTo}
              </span>
              <span className="text-sm text-muted-foreground">{formatMskDay(lastUp.at)}</span>
            </>
          ) : (
            <span className="text-[15px] text-muted-foreground">Повышений на сайте пока нет</span>
          )}
        </Widget>
      )}
    </div>
  );

  const stoppable = new Set(
    (
      await Promise.all(
        onDuty.map(async (d) => (d.userId !== viewer.discordId && (await canStopDuty(viewer, d)) ? d.id : 0)),
      )
    ).filter(Boolean),
  );

  const blocks: HomeBoardBlock[] = [
    // У CD и DCD своих рангов и отчётов нет — блок только если есть свои заявления.
    ...(!tools?.chief || open + revision > 0
      ? [{ id: "widgets" as const, title: "Моё", content: widgets }]
      : []),
    {
      id: "duty",
      title: "На дежурстве",
      content: (
        <div className="grid gap-3">
          <OnDutyBoard duties={onDuty} me={viewer.discordId} stoppable={stoppable} />
          <Link
            href="/ems/work/duty"
            className="justify-self-start text-sm text-amber-300 no-underline hover:underline"
          >
            {tools?.duty ? "Начать или завершить дежурство" : "Все дежурства"}
          </Link>
        </div>
      ),
    },
    {
      id: "events",
      title: "Ближайшие события и сроки",
      content: (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <span className="eyebrow text-[11px] text-muted-foreground">События на неделю</span>
            <UpcomingList items={upcomingOf(soon, now, 5)} empty="На неделю вперёд событий нет." />
          </div>
          <div className="grid content-start gap-2">
            <span className="eyebrow text-[11px] text-muted-foreground">Мои сроки</span>
            <DeadlineList
              items={deadlinesOf(soon, now).slice(0, 5)}
              empty="Сроков на две недели вперёд нет."
            />
          </div>
          <Link
            href="/calendar"
            className="justify-self-start text-sm text-amber-300 no-underline hover:underline"
          >
            Открыть календарь
          </Link>
        </div>
      ),
    },
    ...(departments.length
      ? [
          {
            id: "honor" as const,
            title: "Доска почёта",
            content: (
              <div className="grid gap-3">
                {winners.length ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {winners.map((h) => (
                      <HonorCard
                        key={h.id}
                        h={h}
                        compact
                        avatarUrl={avatars.get(h.userId)?.avatarUrl ?? null}
                        weekStart={parseActionWeek(h.weekKey)?.start ?? h.createdAt}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="m-0 text-sm text-muted-foreground">
                    Куратор отдела ещё не выбирал лучшего сотрудника недели.
                  </p>
                )}
                <Link
                  href="/ems/honor"
                  className="justify-self-start text-sm text-amber-300 no-underline hover:underline"
                >
                  Вся доска почёта
                </Link>
              </div>
            ),
          },
        ]
      : []),
    ...homeBlocks(viewer).map((b) => ({
      id: b.id,
      title: b.title,
      content: <HomeLinks links={b.links} />,
    })),
  ];

  return (
    <>
      <PageHead
        overline="Главная EMS"
        title={name ? `Здравствуйте, ${name}` : "Главная EMS"}
        lead={facts.length ? facts.join(" · ") : undefined}
      />
      <TodoPanel groups={todo} />
      <TodoPanel groups={attention} id="attention" title="Требует внимания" />
      <HomeActions actions={actions} />
      <HomeBoard blocks={blocks} initial={layout} />
    </>
  );
}
