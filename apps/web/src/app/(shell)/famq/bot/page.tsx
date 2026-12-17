import { BOT_TABS, canOpen } from "@shelby/core/site";
import type { Metadata } from "next";
import Link from "next/link";
import { ChangeHistory } from "@/components/bot/change-history";
import { BotCacheNote } from "@/components/bot/cache-note";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { PeriodPicker, StatGrid, StatTile } from "@/components/bot/stats";
import { loadBotChanges, loadBotOptions } from "@/lib/bot-panel";
import { loadHomeStats, parsePeriod } from "@/lib/bot-stats";
import { missingEnv } from "@/lib/env";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Панель бота" };

const when = (d: Date) =>
  d.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  });

/**
 * Главная веб-панели бота Shelby (ТЗ, 16.1): состояние бота, показатели за период (по умолчанию 7 дней),
 * вкладки и последние правки. Карточка ведёт в свой раздел с тем же периодом.
 */
export default async function BotPanelHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const {
    key: periodKey,
    title: periodTitle,
    period,
  } = parsePeriod(typeof sp.period === "string" ? sp.period : undefined);
  const viewer = await getViewer();
  const page = findPage("/famq/bot")!;
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path="/famq/bot" />;
  if (missingEnv().length) return <p className="text-muted-foreground">База не настроена.</p>;

  const [{ options, synced }, changes, st] = await Promise.all([
    loadBotOptions(),
    loadBotChanges(5),
    loadHomeStats(period),
  ]);
  const q = periodKey === "7" ? "" : `period=${periodKey}`;
  const withPeriod = (path: string, extra = "") => {
    const parts = [extra, q].filter(Boolean).join("&");
    return parts ? `${path}?${parts}` : path;
  };
  const botState = st.bot.stale ? "Не отвечает" : st.bot.pending ? "Выполняет задания" : "На связи";
  const names = new Map<string, string>([
    ...options.roles.map((r) => [r.roleId, r.name] as const),
    ...options.channels.map((c) => [c.channelId, c.name] as const),
    ...options.members.map((m) => [m.discordId, m.name] as const),
  ]);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq", label: "FAMQ" }, { label: "Панель бота" }]}
        title="Панель бота"
        lead="Настройки бота Shelby: те же, что в /настройки в Discord."
      />
      <BotCacheNote synced={synced} empty={options.roles.length === 0} />
      <section className="grid gap-3" aria-labelledby="overview">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="overview" className="m-0 font-display text-lg font-semibold">
            Сводка · {periodTitle.toLowerCase()}
          </h2>
          <PeriodPicker current={periodKey} base="/famq/bot" params={{}} />
        </div>
        <StatGrid>
          <StatTile
            label="Бот"
            value={botState}
            tone={st.bot.stale ? "bad" : undefined}
            hint={
              (st.bot.lastDone ? `Последнее задание с сайта — ${when(st.bot.lastDone)}. ` : "") +
              (synced ? `Кэш сервера — ${when(synced)}.` : "Кэш сервера ещё не заполнен.") +
              (st.bot.failed ? ` Не получилось заданий: ${st.bot.failed}.` : "")
            }
            href="/famq/bot/maintenance"
          />
          <StatTile
            label="Заявки в семью"
            value={st.applications.pending + st.applications.claimed}
            hint={`Новых: ${st.applications.pending}, в работе: ${st.applications.claimed}. Подано за период: ${st.applications.submitted}. Смена ника и фракции: ${st.changeRequests}, повышение: ${st.promotionRequests}.`}
          />
          <StatTile
            label="Контракты на проверке"
            value={st.contracts.pending}
            tone={st.contracts.pending ? "warn" : undefined}
            hint={`За период одобрено ${st.contracts.approved}, отклонено ${st.contracts.rejected} (по дате рассмотрения).`}
            href={withPeriod("/famq/bot/contracts", "view=reports&status=PENDING")}
          />
          <StatTile
            label="Активные выговоры"
            value={st.warnings.active}
            hint={`Выдано за период: ${st.warnings.issued}.`}
            href={withPeriod("/famq/bot/moderation", "view=stats")}
          />
          <StatTile
            label="Средний баланс баллов"
            value={st.points.average === null ? null : Math.round(st.points.average)}
            hint={
              `Участников с делом: ${st.points.people}. ` +
              (st.points.threshold === null
                ? "Порог «мало баллов» не задан."
                : `Ниже порога ${st.points.threshold}: ${st.points.below}.`)
            }
            href={withPeriod("/famq/bot/rating", "view=stats")}
          />
          <StatTile
            label="Участников семьи"
            value={st.family.count}
            hint={
              st.family.joined === null
                ? "Изменения состава — для периода с началом."
                : `За период пришло в семью ${st.family.joined}, ушли с сервера ${st.family.left}.`
            }
            href="/famq/bot/members"
          />
        </StatGrid>
      </section>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
        {BOT_TABS.map((t) => (
          <li key={t.key}>
            <Link
              href={`/famq/bot/${t.key}`}
              className="grid h-full gap-1 rounded-xl border bg-card p-4 no-underline transition-colors hover:border-primary/50"
            >
              <span className="font-display font-semibold text-foreground">{t.title}</span>
              <span className="text-sm text-muted-foreground">{t.lead}</span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="grid gap-3" aria-labelledby="recent">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="recent" className="m-0 font-display text-lg font-semibold">
            Последние правки
          </h2>
          <Link href="/famq/bot/maintenance" className="text-sm">
            Вся история
          </Link>
        </div>
        <ChangeHistory changes={changes} names={names} />
      </section>
    </>
  );
}
