import { canOpen } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { StatGrid, StatTile } from "@/components/bot/stats";
import { Denied } from "@/components/denied";
import { Block, Empty, ReportList } from "@/components/famq/blocks";
import { PageHead } from "@/components/shell/page-head";
import { moneyFormatter } from "@/lib/contracts-admin";
import { missingEnv } from "@/lib/env";
import { loadMyContracts } from "@/lib/famq";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Контракты" };

const FILTERS = [
  { key: "", title: "Все" },
  { key: "PENDING", title: "На проверке" },
  { key: "APPROVED", title: "Одобренные" },
  { key: "REJECTED", title: "Отклонённые" },
];

type Props = { searchParams: Promise<{ status?: string; page?: string }> };

/**
 * Е3 «Контракты» участника: свои отчёты со статусами и действующий прайс. Подача — в Discord (панель
 * контрактов бота, скриншот), проверка — у руководства в панели бота: одна система, те же отчёты.
 */
export default async function FamqContractsPage({ searchParams }: Props) {
  const page = findPage("/famq/contracts")!;
  const viewer = await getViewer();
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  if (missingEnv().length || !viewer.discordId)
    return <p className="text-muted-foreground">База не настроена.</p>;
  const q = await searchParams;
  const num = Math.max(1, Number(q.page) || 1);
  const [data, money] = await Promise.all([
    loadMyContracts(viewer.discordId, q.status ?? null, num),
    moneyFormatter(),
  ]);
  const pages = Math.max(1, Math.ceil(data.reports.total / data.size));
  const href = (p: { status?: string | null; page?: number }) => {
    const s = new URLSearchParams();
    const st = p.status === undefined ? data.status : p.status;
    if (st) s.set("status", st);
    if (p.page && p.page > 1) s.set("page", String(p.page));
    return `/famq/contracts${s.size ? `?${s}` : ""}`;
  };
  const { summary: s } = data;

  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq/home", label: "Кабинет" }, { label: "Контракты" }]}
        title="Контракты"
        lead="Ваши отчёты и прайс. Отчёт подаётся в Discord семьи — кнопкой на панели контрактов, со скриншотом."
      />
      <StatGrid>
        <StatTile label="На проверке" value={money(s.money.pending)} />
        <StatTile label="Начислено" value={money(s.money.accrued)} hint="Одобрено, ждёт выплаты." />
        <StatTile label="Выплачено всего" value={money(s.money.paid)} href="/famq/payouts" />
        <StatTile
          label="За 30 дней"
          value={`${s.period.approved} / ${s.period.submitted}`}
          hint="Одобрено из поданных."
        />
      </StatGrid>

      <Block title="Мои отчёты">
        <nav className="flex flex-wrap gap-1.5" aria-label="Статус">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={href({ status: f.key || null, page: 1 })}
              className={cn(
                "rounded-full border px-3 py-1 text-sm no-underline",
                (data.status ?? "") === f.key
                  ? "border-primary bg-glow text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {f.title}
            </Link>
          ))}
        </nav>
        <ReportList rows={data.reports.rows} money={money} />
        {pages > 1 ? (
          <div className="flex items-center gap-3 text-sm">
            {num > 1 ? <Link href={href({ page: num - 1 })}>← Новее</Link> : null}
            <span className="text-muted-foreground">
              Страница {num} из {pages}
            </span>
            {num < pages ? <Link href={href({ page: num + 1 })}>Старее →</Link> : null}
          </div>
        ) : null}
      </Block>

      <Block title="Прайс">
        {data.catalog.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {data.catalog.map((c) => (
              <div key={c.id} className="grid content-start gap-1.5">
                <h3 className="m-0 text-base font-semibold">
                  {c.emoji ? `${c.emoji} ` : ""}
                  {c.name}
                </h3>
                <ul className="m-0 grid list-none gap-1 p-0 text-sm">
                  {c.options.map((o) => (
                    <li key={o.id} className="flex justify-between gap-3 border-b border-border/50 py-1">
                      <span>
                        {o.emoji ? `${o.emoji} ` : ""}
                        {o.name}
                      </span>
                      <span className="tabular-nums">{o.priceText}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <Empty>Каталог контрактов пуст.</Empty>
        )}
      </Block>
    </>
  );
}
