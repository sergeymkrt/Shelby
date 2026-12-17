/**
 * Перевыкладка панелей бота там, где они уже выложены (/панели-обновить): сообщения правятся на месте,
 * без новых уведомлений, ссылки и положение в канале не меняются.
 *
 * Панели со своим ключом места (БП, транспорт, состав, выговоры, ЧС, контракты, роли за реакцию) бот
 * и так знает. Остальные (заявки, предложения, дела, смена ника, задачи, правила) при публикации
 * запоминаются в Setting.PANEL_MESSAGES. Панели с кнопками, выложенные раньше, команда находит поиском:
 * последние сообщения бота в каналах и активных ветках, узнаёт панель по custom_id кнопок.
 */
import { ContractError, rebuildPanels, Setting } from "@shelby/core";
import { listRrPanels, toId } from "@shelby/db";
import { discordErrorText, editMessage, fetchMessage, resolveChannel } from "@shelby/discord";
import {
  ChannelType,
  DiscordAPIError,
  type Message,
  type MessageEditOptions,
  ThreadChannel,
} from "discord.js";
import type { BotContext } from "../framework/types";
import {
  type ButtonPanelKind,
  getPanelLocations,
  mergeLocations,
  type PanelLocation,
  saveLocations,
} from "./panelLocations";
import { contractsCtx } from "../modules/contracts";
import { publish as publishRrPanel } from "../modules/reactionroles";
import { panelPayload as suggestionsPanel, NEW_ID as SUGGEST_ID } from "../modules/suggestions";
import { verificationPanel } from "./applications";
import { refreshBlacklist } from "./blacklist";
import { panelPayload as bphelpPanel } from "./bphelp";
import { OPEN_ID as CASE_ID, panelPayload as caseFilesPanel } from "./casefiles";
import { FACTION_ID, NICK_ID, panelPayload as changeRequestsPanel } from "./changerequests";
import { refreshWarningsList } from "./punishments";
import { refreshRoster } from "./roster";
import { APPLY_ID as PROMOTION_ID, panelPayload as promotionsPanel } from "./promotions";
import { getRulesPayloads } from "./rules";
import { NEW_ID as TASK_ID, panelPayload as tasksPanel } from "./tasks";
import { BJ_PLAY_ID, panelPayload as blackjackPanel } from "./blackjack";
import { refreshPanel as refreshTransport } from "./transport";

/** Панели с кнопками без своего ключа места: узнаются по custom_id. */
export const BUTTON_PANELS = {
  verification: { label: "Панель заявок", customIds: ["med_verify_panel"], payload: verificationPanel },
  suggestions: { label: "Предложения", customIds: [SUGGEST_ID], payload: suggestionsPanel },
  casefiles: { label: "Панель дел", customIds: [CASE_ID], payload: caseFilesPanel },
  changerequests: {
    label: "Смена ника и фракции",
    customIds: [NICK_ID, FACTION_ID],
    payload: changeRequestsPanel,
  },
  tasks: { label: "Задачи", customIds: [TASK_ID], payload: tasksPanel },
  promotions: { label: "Повышение", customIds: [PROMOTION_ID], payload: promotionsPanel },
  blackjack: { label: "Блэкджек", customIds: [BJ_PLAY_ID], payload: blackjackPanel },
} as const satisfies Record<
  ButtonPanelKind,
  { label: string; customIds: readonly string[]; payload: () => object }
>;

/** Сколько последних сообщений канала просматривает поиск. */
const SCAN_LIMIT = 50;

/** custom_id всех компонентов сообщения. */
function customIds(message: Pick<Message, "components">): string[] {
  const ids: string[] = [];
  const walk = (component: unknown) => {
    if (!component || typeof component !== "object") return;
    const c = component as { customId?: unknown; components?: unknown };
    if (typeof c.customId === "string") ids.push(c.customId);
    if (Array.isArray(c.components)) c.components.forEach(walk);
  };
  message.components.forEach(walk);
  return ids;
}

/** Какая это панель (по кнопкам) или null. */
export function panelKindOf(message: Pick<Message, "components">): ButtonPanelKind | null {
  const ids = new Set(customIds(message));
  for (const [kind, panel] of Object.entries(BUTTON_PANELS)) {
    if (panel.customIds.some((id) => ids.has(id))) return kind as ButtonPanelKind;
  }
  return null;
}

/** Поиск панелей с кнопками среди последних сообщений бота в каналах и активных ветках сервера. */
async function scanPanels(ctx: BotContext): Promise<{ found: PanelLocation[]; channels: number }> {
  const guild = ctx.client.guilds.cache.get(ctx.config.serverId);
  const botId = ctx.client.user?.id;
  if (!guild || !botId) return { found: [], channels: 0 };
  const places: { messages: { fetch(options: { limit: number }): Promise<Map<string, Message>> } }[] = [];
  for (const channel of (await guild.channels.fetch()).values()) {
    if (
      channel &&
      (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
    ) {
      places.push(channel);
    }
  }
  for (const thread of (await guild.channels.fetchActiveThreads()).threads.values()) places.push(thread);

  const found: PanelLocation[] = [];
  for (const place of places) {
    let messages;
    try {
      messages = await place.messages.fetch({ limit: SCAN_LIMIT });
    } catch {
      continue; // нет доступа к каналу
    }
    for (const message of messages.values()) {
      if (message.author.id !== botId) continue;
      const kind = panelKindOf(message);
      if (kind) found.push({ kind, channelId: message.channelId, messageIds: [message.id] });
    }
  }
  return { found, channels: places.length };
}

const link = (channelId: string, messageId: string, serverId: string) =>
  `https://discord.com/channels/${serverId}/${channelId}/${messageId}`;

async function refreshButtonPanel(ctx: BotContext, location: PanelLocation): Promise<"ok" | "gone"> {
  const message = await fetchMessage(ctx.client, location.channelId, location.messageIds[0]);
  if (!message) return "gone";
  const payload = BUTTON_PANELS[location.kind as ButtonPanelKind].payload();
  await editMessage(message, payload as MessageEditOptions);
  return "ok";
}

/** Правила: то же число сообщений — правка на месте, иначе старые удаляются и выкладываются заново. */
async function refreshRules(ctx: BotContext, location: PanelLocation): Promise<PanelLocation | null> {
  const channel = await resolveChannel(ctx.client, location.channelId);
  if (!channel || !("messages" in channel) || !channel.isSendable()) return null;
  const payloads = await getRulesPayloads(ctx);
  const old: Message[] = [];
  for (const id of location.messageIds) {
    try {
      old.push(await channel.messages.fetch(id));
    } catch {
      // сообщение удалено
    }
  }
  if (old.length === 0) return null;
  if (old.length === payloads.length) {
    for (const [i, payload] of payloads.entries()) {
      await editMessage(old[i]!, { content: payload.content ?? null, embeds: payload.embeds });
    }
    return location;
  }
  for (const message of old) await message.delete().catch(() => undefined);
  const sent: Message[] = [];
  for (const payload of payloads) {
    sent.push(await channel.send({ content: payload.content ?? undefined, embeds: payload.embeds }));
  }
  return { kind: "rules", channelId: location.channelId, messageIds: sent.map((m) => m.id) };
}

/** Обновляет все панели. Возвращает строки отчёта. */
export async function refreshAllPanels(ctx: BotContext, only: string | null = null): Promise<string[]> {
  const lines: string[] = [];
  /** only — одна панель (ключ BOT_PANELS из @shelby/core/site, сайт), иначе все. */
  const want = (kind: string) => only === null || only === kind;
  const serverId = ctx.config.serverId;

  const step = async (label: string, run: () => Promise<string>) => {
    try {
      lines.push(await run());
    } catch (error) {
      const known = error instanceof DiscordAPIError || error instanceof ContractError;
      const text =
        error instanceof DiscordAPIError
          ? discordErrorText(error)
          : error instanceof ContractError
            ? error.message
            : "ошибка, подробности в логе";
      if (!known) {
        await ctx.logger.logException("event_error", error, { message: `/панели-обновить: ${label}` });
      }
      lines.push(`❌ ${label}: ${text}`);
    }
  };

  // ---- Панели без своего ключа места ----
  let locations = await getPanelLocations(ctx);
  const missing = (Object.keys(BUTTON_PANELS) as ButtonPanelKind[]).filter(
    (kind) => want(kind) && !locations.some((l) => l.kind === kind),
  );
  if (missing.length > 0) {
    const { found, channels } = await scanPanels(ctx);
    locations = mergeLocations(locations, found);
    lines.push(`🔎 Поиск панелей: просмотрено каналов и веток — ${channels}, найдено — ${found.length}.`);
  }
  const kept: PanelLocation[] = [];
  for (const [kind, panel] of Object.entries(BUTTON_PANELS) as [
    ButtonPanelKind,
    (typeof BUTTON_PANELS)[ButtonPanelKind],
  ][]) {
    const own = locations.filter((l) => l.kind === kind);
    if (!want(kind)) {
      kept.push(...own);
      continue;
    }
    if (own.length === 0) {
      lines.push(
        `⚪ ${panel.label}: не найдена — выложи через /настройки${kind === "verification" ? " или /панель-заявок" : ""}`,
      );
      continue;
    }
    await step(panel.label, async () => {
      const done: string[] = [];
      let gone = 0;
      // Место забывается, только если сообщение точно удалено: при ошибке оно остаётся до следующего раза.
      kept.push(...own);
      for (const location of own) {
        if ((await refreshButtonPanel(ctx, location)) === "gone") {
          gone++;
          kept.splice(kept.indexOf(location), 1);
          continue;
        }
        done.push(link(location.channelId, location.messageIds[0]!, serverId));
      }
      if (done.length === 0) return `⚪ ${panel.label}: сообщения удалены — выложи заново`;
      return `✅ ${panel.label}: ${done.join(" ")}${gone ? ` (удалённых забыто: ${gone})` : ""}`;
    });
  }

  const rules = want("rules") ? locations.filter((l) => l.kind === "rules") : [];
  if (!want("rules")) kept.push(...locations.filter((l) => l.kind === "rules"));
  else if (rules.length === 0) {
    lines.push("⚪ Правила: место не запомнено — выложи один раз через /панель-правил");
  }
  for (const location of rules) {
    await step("Правила", async () => {
      kept.push(location);
      const updated = await refreshRules(ctx, location);
      kept.splice(kept.indexOf(location), 1);
      if (!updated) return "⚪ Правила: сообщения удалены — выложи заново через /панель-правил";
      kept.push(updated);
      return `✅ Правила: ${link(updated.channelId, updated.messageIds[0]!, serverId)}`;
    });
  }
  await saveLocations(ctx, kept);

  // ---- Панели со своим ключом места ----
  if (want("bphelp"))
    await step("Помощь с БП", async () => {
      const threadId = toId(await ctx.settings.getSetting(Setting.BP_HELP_PANEL));
      if (!threadId) return "⚪ Помощь с БП: не опубликована";
      const thread = await resolveChannel(ctx.client, threadId);
      if (!(thread instanceof ThreadChannel))
        return "⚪ Помощь с БП: публикация удалена — опубликуй в /настройки";
      const starter = await thread.fetchStarterMessage();
      if (!starter) return "⚪ Помощь с БП: первое сообщение публикации удалено — опубликуй в /настройки";
      await editMessage(starter, bphelpPanel() as MessageEditOptions);
      return `✅ Помощь с БП: ${starter.url}`;
    });

  const listStep = async (label: string, channelKey: string, refresh: () => Promise<string | null>) =>
    step(label, async () => {
      if (!(await ctx.settings.getSetting(channelKey))) return `⚪ ${label}: канал не выбран`;
      const problem = await refresh();
      return problem ? `❌ ${label}: ${problem}` : `✅ ${label}`;
    });
  if (want("transport")) await listStep("Транспорт", Setting.TRANSPORT_MESSAGE, () => refreshTransport(ctx));
  if (want("roster")) await listStep("Состав", Setting.ROSTER_CHANNEL, () => refreshRoster(ctx));
  if (want("warnings"))
    await listStep("Список выговоров", Setting.WARNINGS_CHANNEL, () => refreshWarningsList(ctx));
  if (want("blacklist"))
    await listStep("Чёрный список", Setting.BLACKLIST_CHANNEL, () => refreshBlacklist(ctx));

  if (want("contracts"))
    await step("Панели контрактов", async () => {
      const c = contractsCtx(ctx);
      if ((await c.store.listPanels()).length === 0) return "⚪ Панели контрактов: не опубликованы";
      const [updated, removed] = await rebuildPanels(c);
      return `✅ Панели контрактов: ${updated}${removed ? ` (удалённых забыто: ${removed})` : ""}`;
    });

  if (want("reactionroles"))
    await step("Роли за реакцию", async () => {
      const panels = (await listRrPanels(ctx.db)).filter((p) => p.messageId);
      if (panels.length === 0) return "⚪ Роли за реакцию: панели не опубликованы";
      const results = [];
      for (const panel of panels) results.push(await publishRrPanel(ctx, panel.id));
      const ok = results.filter((r) => r.startsWith("✅")).length;
      const problems = results.filter((r) => !r.startsWith("✅"));
      return `${problems.length ? "⚠️" : "✅"} Роли за реакцию: ${ok} из ${panels.length}${problems.length ? `\n${problems.join("\n")}` : ""}`;
    });

  return lines;
}
