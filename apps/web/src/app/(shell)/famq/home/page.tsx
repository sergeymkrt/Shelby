import { canOpen } from "@shelby/core/site";
import { Avatar } from "@shelby/ui/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { StatGrid, StatTile } from "@/components/bot/stats";
import { EditProvider } from "@/components/content/edit-provider";
import { ERich, EText } from "@/components/content/editable";
import { Denied } from "@/components/denied";
import { Block, botTime, Empty, RatingTable, ReportList } from "@/components/famq/blocks";
import { SignupButton } from "@/components/famq/signup-button";
import { PageHead } from "@/components/shell/page-head";
import { FAMQ_HOME } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { moneyFormatter } from "@/lib/contracts-admin";
import { missingEnv } from "@/lib/env";
import { loadCabinet } from "@/lib/famq";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Кабинет участника" };

const QUICK: [href: string, label: string][] = [
  ["/famq/contracts", "Мои контракты и прайс"],
  ["/famq/payouts", "Выплаты и рейтинг"],
  ["/famq/events", "Игры и мероприятия"],
  ["/famq/members", "Состав семьи"],
  ["/calendar?src=shelby", "Календарь семьи"],
];

/**
 * Е2 «Кабинет участника»: ник, ранг и основная статистика, мои контракты, выплаты, ближайшие игры, рейтинг
 * семьи, объявления (✎ руководства семьи) и быстрые действия. Данные — бота семьи.
 */
export default async function FamqHomePage() {
  const page = findPage("/famq/home")!;
  const viewer = await getViewer();
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  if (missingEnv().length || !viewer.discordId)
    return <p className="text-muted-foreground">База не настроена.</p>;
  const me = viewer.discordId;
  const [content, cab, money] = await Promise.all([
    loadPageContent(FAMQ_HOME),
    loadCabinet(me),
    moneyFormatter(),
  ]);
  const { summary: s } = cab;

  return (
    <EditProvider {...content}>
      <PageHead overline="Shelby FAMQ" title="Кабинет участника" />
      <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5">
        <Avatar
          src={viewer.profile?.avatarUrl ?? null}
          initials={viewer.profile?.initials ?? "?"}
          className="size-14"
        />
        <span className="grid gap-0.5">
          <span className="font-display text-xl font-semibold">
            {s.nick ?? viewer.profile?.nick ?? "Участник"}
          </span>
          <span className="text-sm text-primary">{cab.rank ?? "Ранг не назначен"}</span>
          <span className="text-sm text-muted-foreground">
            {[
              s.static ? `Static ${s.static}` : null,
              s.joinedAt ? `в семье с ${botTime(s.joinedAt).slice(0, 10)}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Дела в боте пока нет"}
          </span>
        </span>
      </section>

      <StatGrid>
        <StatTile label="Баллы" value={s.points} hint="Как в /профиль у бота." />
        <StatTile
          label="Активные выговоры"
          value={s.activeWarnings}
          tone={s.activeWarnings ? "bad" : undefined}
        />
        <StatTile
          label="Контракты за 30 дней"
          value={`${s.period.approved} / ${s.period.submitted}`}
          hint={`Одобрено из поданных · ${money(s.period.sum)}`}
          href="/famq/contracts"
        />
        <StatTile
          label="Начислено к выплате"
          value={money(s.money.accrued)}
          hint={s.money.pending ? `Ещё на проверке: ${money(s.money.pending)}` : undefined}
          href="/famq/payouts"
        />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <Block title="Мои контракты" href="/famq/contracts">
          <ReportList rows={cab.reports} money={money} />
        </Block>
        <Block title="Мои выплаты" href="/famq/payouts">
          {cab.payouts.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {cab.payouts.map((p) => (
                <li
                  key={p.payoutId}
                  className="flex justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
                >
                  <span>
                    Выплата #{p.payoutId} · {botTime(p.createdAt)}
                  </span>
                  <span className="font-semibold tabular-nums">{money(p.sum)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Выплат пока не было.</Empty>
          )}
        </Block>
        <Block title="Ближайшие игры" href="/famq/events">
          {cab.games.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {cab.games.map((g) => (
                <li
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2"
                >
                  <span className="grid">
                    <span className="font-medium">{g.gameName}</span>
                    <span className="text-sm text-muted-foreground">
                      {botTime(g.startsAt)} МСК · записано {g.participants.length}
                    </span>
                  </span>
                  {g.status === "SCHEDULED" ? (
                    <SignupButton eventId={g.id} joined={g.participants.includes(me)} />
                  ) : (
                    <span className="text-sm text-success">Идёт</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Анонсов игр нет.</Empty>
          )}
        </Block>
        <Block title="Рейтинг семьи за 30 дней" href="/famq/payouts#rating">
          <RatingTable rows={cab.rating.top} me={me} money={money} />
          {cab.rating.mine && cab.rating.mine.place > cab.rating.top.length ? (
            <p className="m-0 text-sm text-muted-foreground">
              Ваше место — {cab.rating.mine.place} из {cab.rating.total}.
            </p>
          ) : null}
        </Block>
        <section className="grid content-start gap-3 rounded-xl border bg-card p-5">
          <EText k="news.title" as="h2" className="m-0 font-display text-lg font-semibold" />
          <ERich k="news.body" className="text-muted-foreground" />
        </section>
        <Block title="Быстрые действия">
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {QUICK.map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="text-amber-300 no-underline hover:underline">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <p className="m-0 text-sm text-muted-foreground">
            Отчёт о контракте, заявки на смену ника и повышение подаются в Discord семьи — кнопками на панелях
            бота.
          </p>
        </Block>
      </div>
    </EditProvider>
  );
}
