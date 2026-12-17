import { canOpen } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { StatGrid, StatTile } from "@/components/bot/stats";
import { Denied } from "@/components/denied";
import { Block, botTime, Empty, RatingTable } from "@/components/famq/blocks";
import { PageHead } from "@/components/shell/page-head";
import { moneyFormatter } from "@/lib/contracts-admin";
import { missingEnv } from "@/lib/env";
import { loadContractRating, loadMyPayouts } from "@/lib/famq";
import { RATING_PERIODS, ratingPeriod } from "@/lib/famq-shared";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Выплаты и рейтинги" };

type Props = { searchParams: Promise<{ period?: string }> };

/**
 * Е4 «Выплаты и рейтинги»: статусы «Ожидает» (на проверке), «Начислено» (одобрено, не выплачено),
 * «Выплачено»; история выплат с тем, кто провёл; рейтинг семьи по сумме одобренных контрактов.
 */
export default async function FamqPayoutsPage({ searchParams }: Props) {
  const page = findPage("/famq/payouts")!;
  const viewer = await getViewer();
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  if (missingEnv().length || !viewer.discordId)
    return <p className="text-muted-foreground">База не настроена.</p>;
  const me = viewer.discordId;
  const period = ratingPeriod((await searchParams).period);
  const [data, rating, money] = await Promise.all([
    loadMyPayouts(me),
    loadContractRating(me, period.days, 50),
    moneyFormatter(),
  ]);
  const { money: m } = data.summary;

  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq/home", label: "Кабинет" }, { label: "Выплаты и рейтинги" }]}
        title="Выплаты и рейтинги"
        lead="Выплату проводит руководство семьи: одобренные отчёты закрываются одной выплатой."
      />
      <StatGrid>
        <StatTile label="Ожидает проверки" value={money(m.pending)} href="/famq/contracts?status=PENDING" />
        <StatTile label="Начислено" value={money(m.accrued)} hint="Войдёт в следующую выплату." />
        <StatTile label="Выплачено всего" value={money(m.paid)} />
        <StatTile
          label={`Место в рейтинге (${period.title})`}
          value={rating.mine ? `${rating.mine.place} из ${rating.total}` : "—"}
        />
      </StatGrid>

      <Block title="История выплат">
        {data.payouts.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-normal">Выплата</th>
                <th className="py-1 pr-2 font-normal">Когда</th>
                <th className="py-1 pr-2 font-normal">Провёл</th>
                <th className="py-1 pr-2 text-right font-normal">Отчётов</th>
                <th className="py-1 text-right font-normal">Сумма</th>
              </tr>
            </thead>
            <tbody>
              {data.payouts.map((p) => (
                <tr key={p.payoutId}>
                  <td className="py-1 pr-2">#{p.payoutId}</td>
                  <td className="py-1 pr-2">{botTime(p.createdAt)}</td>
                  <td className="py-1 pr-2">{p.actor}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{p.reports}</td>
                  <td className="py-1 text-right font-semibold tabular-nums">{money(p.sum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>Выплат пока не было.</Empty>
        )}
      </Block>

      <Block title="Рейтинг по контрактам" id="rating">
        <nav className="flex flex-wrap gap-1.5" aria-label="Период">
          {RATING_PERIODS.map((p) => (
            <Link
              key={p.key}
              href={`/famq/payouts?period=${p.key}#rating`}
              className={cn(
                "rounded-full border px-3 py-1 text-sm no-underline",
                p.key === period.key ? "border-primary bg-glow text-foreground" : "text-muted-foreground",
              )}
            >
              {p.title}
            </Link>
          ))}
        </nav>
        <p className="m-0 text-sm text-muted-foreground">Сумма одобренных отчётов по дате проверки.</p>
        <RatingTable rows={rating.top} me={me} money={money} />
      </Block>
    </>
  );
}
