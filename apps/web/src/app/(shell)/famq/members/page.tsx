import { canOpen } from "@shelby/core/site";
import { Avatar } from "@shelby/ui/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { StatGrid, StatTile } from "@/components/bot/stats";
import { Denied } from "@/components/denied";
import { Block, botDay, botTime, Empty, ReportList } from "@/components/famq/blocks";
import { PageHead } from "@/components/shell/page-head";
import { moneyFormatter } from "@/lib/contracts-admin";
import { missingEnv } from "@/lib/env";
import { loadMemberCard, loadMembers } from "@/lib/famq";
import { formatMskDay } from "@/lib/format";
import { findPage } from "@/lib/pages";
import { getViewer, initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Состав семьи" };

type Props = { searchParams: Promise<{ q?: string; m?: string }> };

/**
 * Е6 «Состав семьи»: участники по рангам (как канал состава у бота), поиск, кто пришёл и ушёл за 30 дней,
 * карточка участника (ранг, дело, ники, контракты; баллы и выговоры — руководству). Только просмотр:
 * приём, ники, ранги и исключение — в Discord, через бота (процесс не фиксируем, ТЗ Е6).
 */
export default async function FamqMembersPage({ searchParams }: Props) {
  const page = findPage("/famq/members")!;
  const viewer = await getViewer();
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  if (missingEnv().length) return <p className="text-muted-foreground">База не настроена.</p>;
  const q = await searchParams;
  const lead = viewer.access.familyLead || canOpen(viewer.access, "bot-admin");
  const memberId = q.m && /^\d{15,20}$/.test(q.m) ? q.m : null;
  if (memberId) return <MemberCard memberId={memberId} lead={lead} />;

  const data = await loadMembers();
  const needle = (q.q ?? "").trim().toLowerCase();
  const match = (p: { name: string; profile: { nick: string | null; static: string | null } | null }) =>
    !needle ||
    p.name.toLowerCase().includes(needle) ||
    (p.profile?.nick ?? "").toLowerCase().includes(needle) ||
    (p.profile?.static ?? "").includes(needle);
  const groups = data.groups
    .map((g) => ({ ...g, people: g.people.filter(match) }))
    .filter((g) => g.people.length);
  const joined = data.movement.filter((m) => !m.leftAt);
  const left = data.movement.filter((m) => m.leftAt);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq/home", label: "Кабинет" }, { label: "Состав" }]}
        title="Состав семьи"
        lead="По рангам, как в канале состава. Приём, ники и ранги меняются в Discord через бота."
      />
      <StatGrid>
        <StatTile label="В составе" value={data.total} />
        {data.groups.slice(0, 3).map((g) => (
          <StatTile key={g.key} label={`${g.emoji} ${g.title}`} value={g.people.length} />
        ))}
      </StatGrid>
      <form className="flex flex-wrap gap-2" action="/famq/members">
        <input
          name="q"
          defaultValue={q.q ?? ""}
          placeholder="Ник, имя или Static"
          aria-label="Поиск по составу"
          className="h-9 min-w-60 rounded-md border bg-background px-3 text-sm"
        />
        <button type="submit" className="h-9 rounded-md border px-3 text-sm">
          Найти
        </button>
        {needle ? (
          <Link href="/famq/members" className="self-center text-sm">
            Сбросить
          </Link>
        ) : null}
      </form>
      {groups.length ? (
        groups.map((g) => (
          <Block key={g.key} title={`${g.emoji} ${g.title} · ${g.people.length}`}>
            <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {g.people.map((p) => (
                <li key={p.discordId}>
                  <Link
                    href={`/famq/members?m=${p.discordId}`}
                    className="flex items-center gap-3 rounded-lg border px-3 py-2 text-foreground no-underline hover:border-primary/50"
                  >
                    <Avatar src={p.avatarUrl} initials={initialsOf(p.name)} className="size-9" />
                    <span className="grid min-w-0">
                      <span className="truncate font-medium">
                        {p.name}
                        {p.chief ? <span className="text-primary"> · Chief</span> : null}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {[
                          p.profile?.static ? `Static ${p.profile.static}` : null,
                          p.profile?.joinedAt ? `с ${botDay(p.profile.joinedAt)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Дела нет"}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Block>
        ))
      ) : (
        <Empty>{needle ? "Никого не нашлось." : "Ранги состава не настроены в боте."}</Empty>
      )}
      <Block title="Движение за 30 дней">
        {data.movement.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <h3 className="m-0 text-sm font-semibold">Пришли на сервер · {joined.length}</h3>
              {joined.map((m) => (
                <span key={m.discordId} className="text-sm">
                  {m.name}{" "}
                  <span className="text-muted-foreground">
                    · {m.joinedAt ? formatMskDay(m.joinedAt) : "—"}
                  </span>
                </span>
              ))}
            </div>
            <div className="grid content-start gap-1.5">
              <h3 className="m-0 text-sm font-semibold">Ушли · {left.length}</h3>
              {left.map((m) => (
                <span key={m.discordId} className="text-sm">
                  {m.name} <span className="text-muted-foreground">· {formatMskDay(m.leftAt!)}</span>
                </span>
              ))}
            </div>
          </div>
        ) : (
          <Empty>За 30 дней никто не пришёл и не ушёл.</Empty>
        )}
      </Block>
    </>
  );
}

async function MemberCard({ memberId, lead }: { memberId: string; lead: boolean }) {
  const [card, money] = await Promise.all([loadMemberCard(memberId, lead), moneyFormatter()]);
  const crumbs = [
    { href: "/famq/home", label: "Кабинет" },
    { href: "/famq/members", label: "Состав" },
  ];
  if (!card)
    return (
      <>
        <PageHead crumbs={crumbs} title="Участник не найден" />
        <Empty>Такого участника нет в составе и в делах бота.</Empty>
      </>
    );
  const s = card.summary;
  return (
    <>
      <PageHead
        crumbs={[...crumbs, { label: card.name }]}
        title={card.name}
        lead={card.rank ?? "Ранг не назначен"}
      />
      <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5">
        <Avatar src={card.avatarUrl} initials={initialsOf(card.name)} className="size-14" />
        <span className="grid gap-0.5 text-sm text-muted-foreground">
          {s.nick ? <span>Игровой ник: {s.nick}</span> : null}
          {s.static ? <span>Static: {s.static}</span> : null}
          <span>{s.joinedAt ? `В семье с ${botDay(s.joinedAt)}` : "Даты приёма нет"}</span>
          {!card.onServer ? <span className="text-destructive">Не на сервере семьи</span> : null}
        </span>
      </section>
      <StatGrid>
        <StatTile
          label="Контракты за 30 дней"
          value={`${s.period.approved} / ${s.period.submitted}`}
          hint="Одобрено из поданных."
        />
        <StatTile label="Выплачено всего" value={money(s.money.paid)} />
        {lead ? <StatTile label="Баллы" value={s.points} /> : null}
        {lead ? (
          <StatTile
            label="Активные выговоры"
            value={s.activeWarnings}
            tone={s.activeWarnings ? "bad" : undefined}
          />
        ) : null}
      </StatGrid>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block title={`Контракты · ${card.reportsTotal}`}>
          <ReportList rows={card.reports} money={money} />
        </Block>
        <Block title="Смены ника">
          {card.nicks.length ? (
            <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
              {card.nicks.map((n) => (
                <li key={n.id}>
                  {n.oldNick ?? "—"} → {n.newNick ?? "—"}{" "}
                  <span className="text-muted-foreground">
                    · {botTime(n.createdAt)}
                    {n.autoRestored ? " · восстановлен ботом" : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Ник не менялся.</Empty>
          )}
        </Block>
        {card.warnings ? (
          <Block
            title="Выговоры"
            href={`/famq/bot/moderation?view=stats&member=${memberId}`}
            more="Статистика"
          >
            {card.warnings.length ? (
              <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                {card.warnings.map((w) => (
                  <li key={w.id} className={w.active ? "" : "text-muted-foreground"}>
                    #{w.id} · {w.reason} · {w.author} · {botDay(w.createdAt)}
                    {w.active ? "" : " · снят"}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Выговоров нет.</Empty>
            )}
          </Block>
        ) : null}
        {card.points ? (
          <Block title="Баллы" href={`/famq/bot/rating?view=stats&member=${memberId}`} more="Статистика">
            {card.points.history.length ? (
              <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                {card.points.history.map((h) => (
                  <li key={h.id}>
                    <span className={h.amount < 0 ? "text-destructive" : "text-success"}>
                      {h.amount > 0 ? `+${h.amount}` : h.amount}
                    </span>{" "}
                    → {h.balanceAfter} · {h.reason}{" "}
                    <span className="text-muted-foreground">· {botDay(h.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Операций с баллами нет.</Empty>
            )}
          </Block>
        ) : null}
      </div>
    </>
  );
}
