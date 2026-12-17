import { BOT_TABS, canOpen, isBotTab } from "@shelby/core/site";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangeHistory } from "@/components/bot/change-history";
import { BotCacheNote } from "@/components/bot/cache-note";
import { Commands } from "@/components/bot/commands";
import { ContractCatalog } from "@/components/bot/contract-catalog";
import { ContractCleanup } from "@/components/bot/contract-cleanup";
import { ContractPayouts } from "@/components/bot/contract-payouts";
import { ContractReports } from "@/components/bot/contract-reports";
import { ContractRoles } from "@/components/bot/contract-roles";
import { GameEvents, GamesCatalog } from "@/components/bot/games";
import { Maintenance } from "@/components/bot/maintenance";
import { Panels } from "@/components/bot/panels";
import { ScoinView } from "@/components/bot/scoin";
import { Reminders } from "@/components/bot/reminders";
import { RulesEditor } from "@/components/bot/rules-editor";
import { ContractStatsView, PointsStatsView, WarningStatsView } from "@/components/bot/stats-views";
import { Vehicles } from "@/components/bot/vehicles";
import { Denied } from "@/components/denied";
import { FamilySectionForm } from "@/components/family/settings-form";
import { PageHead } from "@/components/shell/page-head";
import {
  loadBotChanges,
  loadBotOptions,
  loadCommands,
  loadGames,
  loadContractRoleScopes,
  loadMaintenance,
  loadPanels,
  loadReminders,
  loadScoin,
  countTempVoice,
  loadRules,
  loadTabSections,
  loadVehicles,
} from "@/lib/bot-panel";
import { loadContractStats, loadPointsStats, loadWarningStats, parsePeriod } from "@/lib/bot-stats";
import { loadCatalog, loadPayouts, loadReports } from "@/lib/contracts-admin";
import { TAB_VIEWS, tabView } from "@/lib/contracts-shared";
import { missingEnv } from "@/lib/env";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

type Props = {
  params: Promise<{ tab: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tab: key } = await params;
  const tab = BOT_TABS.find((t) => t.key === key);
  return tab ? { title: tab.title } : {};
}

/** Вкладка панели бота: разделы настроек из `FAMILY_SETTINGS` с этой вкладкой. */
export default async function BotTabPage({ params, searchParams }: Props) {
  const { tab } = await params;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const view = tabView(tab, one("view"));
  const cv = (v: string) => tab === "contracts" && view === v;
  if (!isBotTab(tab)) notFound();
  const path = `/famq/bot/${tab}`;
  const page = findPage(path)!;
  const viewer = await getViewer();
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={path} />;
  if (missingEnv().length) return <p className="text-muted-foreground">База не настроена.</p>;

  const info = BOT_TABS.find((t) => t.key === tab)!;
  const [
    { options, familyRoleId, synced },
    sections,
    changes,
    contractScopes,
    rules,
    vehicles,
    panels,
    commands,
    reminders,
    games,
    tempVoice,
    scoin,
    maintenance,
  ] = await Promise.all([
    loadBotOptions(),
    view && view !== "settings" ? Promise.resolve([]) : loadTabSections(tab),
    tab === "maintenance" ? loadBotChanges(50) : Promise.resolve([]),
    cv("settings") ? loadContractRoleScopes() : Promise.resolve(null),
    tab === "members" ? loadRules() : Promise.resolve(null),
    tab === "members" ? loadVehicles() : Promise.resolve(null),
    tab === "panels" ? loadPanels() : Promise.resolve(null),
    tab === "commands" ? loadCommands() : Promise.resolve(null),
    tab === "reminders" ? loadReminders() : Promise.resolve(null),
    tab === "fun" && (view === "games" || view === "events") ? loadGames() : Promise.resolve(null),
    tab === "fun" && view === "settings" ? countTempVoice() : Promise.resolve(null),
    tab === "fun" && view === "scoin"
      ? loadScoin(/^\d{15,20}$/.test(one("member")) ? one("member") : null)
      : Promise.resolve(null),
    tab === "maintenance" ? loadMaintenance() : Promise.resolve(null),
  ]);
  const period = parsePeriod(one("period") || undefined);
  const memberParam = /^\d{15,20}$/.test(one("member")) ? one("member") : null;
  const stats = view === "stats";
  const [catalog, reports, payouts, contractStats, warningStats, pointStats] = await Promise.all([
    cv("catalog") || cv("reports") || cv("stats") ? loadCatalog() : Promise.resolve(null),
    cv("reports")
      ? loadReports({
          status: one("status"),
          category: one("category"),
          member: one("member"),
          page: one("page"),
        })
      : Promise.resolve(null),
    cv("payouts") ? loadPayouts() : Promise.resolve(null),
    cv("stats")
      ? loadContractStats(period.period, memberParam, Number(one("category")) || null)
      : Promise.resolve(null),
    stats && tab === "moderation"
      ? loadWarningStats(period.period, memberParam, /^\d{15,20}$/.test(one("author")) ? one("author") : null)
      : Promise.resolve(null),
    stats && tab === "rating" ? loadPointsStats(period.period, memberParam) : Promise.resolve(null),
  ]);
  const names = new Map<string, string>([
    ...options.roles.map((r) => [r.roleId, r.name] as const),
    ...options.channels.map((c) => [c.channelId, c.name] as const),
    ...options.members.map((m) => [m.discordId, m.name] as const),
  ]);

  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq/bot", label: "Панель бота" }, { label: info.title }]}
        title={info.title}
        lead={info.lead}
      />
      <BotCacheNote synced={synced} empty={options.roles.length === 0} />
      {view ? (
        <nav className="flex flex-wrap gap-1 border-b" aria-label="Разделы вкладки">
          {(TAB_VIEWS[tab] ?? []).map((v) => (
            <Link
              key={v.key}
              href={v.key === "settings" ? path : `${path}?view=${v.key}`}
              aria-current={v.key === view ? "page" : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm no-underline ${v.key === view ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {v.title}
            </Link>
          ))}
        </nav>
      ) : null}
      {catalog && cv("catalog") ? <ContractCatalog categories={catalog} channels={options.channels} /> : null}
      {reports && catalog ? (
        <ContractReports
          {...reports}
          filter={{ status: one("status"), category: one("category"), member: one("member") }}
          categories={catalog.map((c) => ({ id: c.id, name: c.name }))}
          members={options.members}
        />
      ) : null}
      {payouts ? <ContractPayouts preview={payouts.preview} history={payouts.history} /> : null}
      {cv("cleanup") ? <ContractCleanup members={options.members} /> : null}
      {contractStats && catalog ? (
        <ContractStatsView
          stats={contractStats}
          path={path}
          period={period.key}
          member={memberParam ?? ""}
          category={one("category")}
          members={options.members}
          categories={catalog.map((c) => ({ id: c.id, name: c.name }))}
        />
      ) : null}
      {warningStats ? (
        <WarningStatsView
          stats={warningStats}
          path={path}
          period={period.key}
          from={period.period.since}
          member={memberParam ?? ""}
          author={one("author")}
          members={options.members}
        />
      ) : null}
      {pointStats ? (
        <PointsStatsView
          stats={pointStats}
          path={path}
          period={period.key}
          from={period.period.since}
          member={memberParam ?? ""}
          members={options.members}
        />
      ) : null}
      {tempVoice !== null ? (
        <p className="m-0 text-sm text-muted-foreground">
          Временных голосовых каналов сейчас: <strong className="text-foreground">{tempVoice}</strong>.
        </p>
      ) : null}
      {sections.length ? (
        <div className="grid gap-4">
          {sections.map(({ section, initial }) => (
            <FamilySectionForm
              key={section.key}
              section={section}
              initial={initial}
              options={options}
              familyRoleId={familyRoleId}
            />
          ))}
        </div>
      ) : null}
      {panels ? (
        <Panels
          panels={panels.panels}
          checkedAt={panels.checkedAt}
          jobs={panels.jobs}
          channels={options.channels}
        />
      ) : null}
      {commands ? (
        <Commands
          commands={commands}
          roles={options.roles.map((r) => ({ id: r.roleId, label: r.name }))}
          channels={options.channels
            .filter((c) => c.type === 0 || c.type === 5 || c.type === 15)
            .map((c) => ({
              id: c.channelId,
              label: `${c.parentName ? `${c.parentName} / ` : ""}#${c.name}`,
            }))}
        />
      ) : null}
      {games && view === "games" ? (
        <GamesCatalog
          games={games.games}
          roles={options.roles.map((r) => ({ id: r.roleId, label: r.name }))}
          channels={options.channels
            .filter((c) => c.type === 0 || c.type === 5 || c.type === 15)
            .map((c) => ({
              id: c.channelId,
              label: `${c.parentName ? `${c.parentName} / ` : ""}#${c.name}`,
            }))}
        />
      ) : null}
      {games && view === "events" ? (
        <GameEvents
          games={games.games}
          events={games.events}
          jobs={games.jobs}
          members={options.members.map((m) => ({ id: m.discordId, label: m.name }))}
        />
      ) : null}
      {scoin ? (
        <ScoinView
          data={scoin}
          members={options.members.map((m) => ({ id: m.discordId, label: m.name }))}
          member={/^\d{15,20}$/.test(one("member")) ? one("member") : ""}
          path={path}
        />
      ) : null}
      {reminders ? (
        <Reminders
          items={reminders.items}
          contract={reminders.contract}
          timezone={reminders.timezone}
          reportChannel={reminders.reportChannelId}
          roles={options.roles.map((r) => ({ id: r.roleId, label: r.name }))}
          members={options.members.map((m) => ({ id: m.discordId, label: m.name }))}
          channels={options.channels
            .filter((c) => c.type === 0 || c.type === 5 || c.type === 15)
            .map((c) => ({
              id: c.channelId,
              label: `${c.parentName ? `${c.parentName} / ` : ""}#${c.name}`,
            }))}
        />
      ) : null}
      {vehicles ? <Vehicles vehicles={vehicles} roles={options.roles} /> : null}
      {rules ? <RulesEditor initial={rules.json} custom={rules.custom} /> : null}
      {contractScopes ? <ContractRoles scopes={contractScopes} roles={options.roles} /> : null}
      {maintenance ? <Maintenance data={maintenance} /> : null}
      {tab === "maintenance" ? (
        <section className="grid gap-3" aria-labelledby="history">
          <h2 id="history" className="m-0 font-display text-lg font-semibold">
            История правок настроек
          </h2>
          <ChangeHistory changes={changes} names={names} />
        </section>
      ) : null}
    </>
  );
}
