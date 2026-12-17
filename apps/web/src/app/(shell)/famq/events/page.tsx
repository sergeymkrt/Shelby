import { canOpen } from "@shelby/core/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { Block, botTime, Empty } from "@/components/famq/blocks";
import { SignupButton } from "@/components/famq/signup-button";
import { PageHead } from "@/components/shell/page-head";
import { missingEnv } from "@/lib/env";
import { loadGames } from "@/lib/famq";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Мероприятия" };

const STATUS: Record<string, string> = {
  SCHEDULED: "Запись открыта",
  STARTED: "Идёт",
  FINISHED: "Завершена",
  DELETED: "Завершена",
  CANCELLED: "Отменена",
};

/**
 * Е5 «Мероприятия»: анонсы игр бота семьи (`/игра` и панель бота) — запись и снятие записи, кто записан,
 * прошедшие. Те же данные, что пост в Discord: бот перерисовывает его после записи на сайте. В календаре —
 * фильтр «Shelby». Розыгрыши и колесо — идея, не утверждена (ТЗ, Е5).
 */
export default async function FamqEventsPage() {
  const page = findPage("/famq/events")!;
  const viewer = await getViewer();
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  if (missingEnv().length || !viewer.discordId)
    return <p className="text-muted-foreground">База не настроена.</p>;
  const me = viewer.discordId;
  const { upcoming, past } = await loadGames();
  const lead = viewer.access.familyLead || canOpen(viewer.access, "bot-admin");

  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq/home", label: "Кабинет" }, { label: "Мероприятия" }]}
        title="Мероприятия"
        lead="Игры семьи: запись здесь и кнопкой под анонсом в Discord — одно и то же. Время — МСК."
        actions={
          <span className="flex flex-wrap gap-4 text-sm">
            <Link href="/calendar?src=shelby">В календаре</Link>
            {lead ? <Link href="/famq/bot/fun?view=events">Анонсировать игру</Link> : null}
          </span>
        }
      />
      <Block title="Ближайшие">
        {upcoming.length ? (
          <ul className="m-0 grid list-none gap-3 p-0">
            {upcoming.map((g) => (
              <li
                key={g.id}
                id={`game-${g.id}`}
                className="grid scroll-mt-20 gap-3 rounded-lg border p-4 target:border-primary sm:grid-cols-[96px_minmax(0,1fr)]"
              >
                {g.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- внешняя картинка игры из бота
                  <img src={g.imageUrl} alt="" className="aspect-square w-24 rounded-md object-cover" />
                ) : (
                  <span className="hidden sm:block" />
                )}
                <div className="grid content-start gap-1.5">
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-display text-lg font-semibold">{g.gameName}</span>
                    <span className="text-sm text-muted-foreground">{STATUS[g.status] ?? g.status}</span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {botTime(g.startsAt)} МСК · организатор {g.author}
                  </span>
                  {g.extra ? <span className="text-sm">{g.extra}</span> : null}
                  <span className="text-sm">
                    Записано {g.people.length}
                    {g.people.length ? `: ${g.people.map((p) => p.name).join(", ")}` : ""}
                  </span>
                  {g.status === "SCHEDULED" ? (
                    <SignupButton eventId={g.id} joined={g.participants.includes(me)} />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Анонсов нет. Игру анонсируют командой /игра в Discord семьи.</Empty>
        )}
      </Block>
      <Block title="Прошедшие">
        {past.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {past.map((g) => (
              <li
                key={g.id}
                className="flex flex-wrap justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
              >
                <span>
                  <span className="font-medium">{g.gameName}</span> · {botTime(g.startsAt)}
                </span>
                <span className="text-muted-foreground">
                  {STATUS[g.status] ?? g.status} · участников {g.people.length}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Прошедших игр нет.</Empty>
        )}
      </Block>
    </>
  );
}
