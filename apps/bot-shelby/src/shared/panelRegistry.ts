/**
 * Реестр панелей для сайта (вкладка «Панели Discord», ТЗ 15.11) и задания `panels` из `family_bot_jobs`:
 * проверить все панели (есть ли сообщение, хватает ли прав), обновить одну или все, опубликовать в канал.
 * После любого задания реестр `family_panels` переписывается заново.
 */
import { ContractError, getSettings, Setting, spawnPanel } from "@shelby/core";
import { BOT_PANELS, type PanelJob, type PanelState } from "@shelby/core/site";
import { listRrPanels, replaceFamilyPanels, toId, type FamilyPanelRow } from "@shelby/db";
import { discordErrorText, fetchMessage, resolveChannel, sendTo } from "@shelby/discord";
import {
  DiscordAPIError,
  ForumChannel,
  type GuildBasedChannel,
  PermissionFlagsBits,
  ThreadChannel,
} from "discord.js";
import type { BotContext } from "../framework/types";
import { contractsCtx } from "../modules/contracts";
import { panelPayload as suggestionsPanel } from "../modules/suggestions";
import { verificationPanel } from "./applications";
import { panelPayload as blackjackPanel } from "./blackjack";
import { panelPayload as bphelpPanel, publishPanel as publishBpPanel } from "./bphelp";
import { panelPayload as caseFilesPanel } from "./casefiles";
import { panelPayload as changeRequestsPanel } from "./changerequests";
import { panelMessage as contractPanel } from "./contracts/notifier";
import { type ButtonPanelKind, getPanelLocations, rememberPanel } from "./panelLocations";
import { refreshAllPanels } from "./panels";
import { panelPayload as promotionsPanel } from "./promotions";
import { getRulesPayloads, sendRulesToChannel } from "./rules";
import { panelPayload as tasksPanel } from "./tasks";
import { panelPayload as transportPanel, publishPanel as publishTransport } from "./transport";

const BUTTON_PAYLOADS: Record<ButtonPanelKind, () => object> = {
  verification: verificationPanel,
  suggestions: suggestionsPanel,
  casefiles: caseFilesPanel,
  changerequests: changeRequestsPanel,
  tasks: tasksPanel,
  promotions: promotionsPanel,
  blackjack: blackjackPanel,
};
const isButtonKind = (kind: string): kind is ButtonPanelKind => Object.hasOwn(BUTTON_PAYLOADS, kind);

/** JSON сообщения: билдеры discord.js сериализуются через toJSON. */
const json = (payload: unknown) => {
  try {
    return JSON.stringify(payload, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v));
  } catch {
    return null;
  }
};

/** Пример сообщения панели для сайта. Ошибка — без примера: реестр важнее. */
async function previewOf(ctx: BotContext, kind: string): Promise<string | null> {
  try {
    if (isButtonKind(kind)) return json(BUTTON_PAYLOADS[kind]());
    if (kind === "bphelp") return json(bphelpPanel());
    if (kind === "rules") {
      const [first] = await getRulesPayloads(ctx);
      return first ? json(first) : null;
    }
    if (kind === "transport") return json(await transportPanel(ctx.db, ctx.settings));
    if (kind === "contracts") {
      const c = contractsCtx(ctx);
      const { embed, components } = contractPanel(await getSettings(c), await c.store.listCategories(true));
      return json({ embeds: [embed], components });
    }
  } catch {
    // нет категорий, битые правила — пример не нужен
  }
  return null;
}

const NEEDED = [
  [PermissionFlagsBits.ViewChannel, "Просматривать канал"],
  [PermissionFlagsBits.SendMessages, "Отправлять сообщения"],
  [PermissionFlagsBits.EmbedLinks, "Встраивать ссылки"],
  [PermissionFlagsBits.ReadMessageHistory, "Читать историю сообщений"],
] as const;

/** Каких прав бота не хватает в канале (пусто — всё есть или не проверить). */
function missingPermissions(ctx: BotContext, channel: GuildBasedChannel): string[] {
  const me = channel.guild.members.me;
  if (!me) return [];
  const perms = channel.permissionsFor(me);
  if (!perms) return [];
  return NEEDED.filter(([flag]) => {
    if (flag === PermissionFlagsBits.SendMessages && channel.isThread()) {
      return !perms.has(PermissionFlagsBits.SendMessagesInThreads);
    }
    return !perms.has(flag);
  }).map(([, name]) => name);
}

interface Place {
  channelId: string | null;
  messageId: string | null;
}

/** Состояние одного места: сообщение на месте, удалено, нет прав. */
async function checkPlace(ctx: BotContext, kind: string, place: Place): Promise<FamilyPanelRow> {
  const row = (state: PanelState, detail: string | null = null): FamilyPanelRow => ({
    kind,
    channelId: place.channelId,
    messageId: place.messageId,
    url: null,
    state,
    detail,
    preview: null,
  });
  if (!place.channelId) return row("none");
  const channel = await resolveChannel(ctx.client, place.channelId);
  if (!channel || !("guild" in channel)) return row("missing", "Канал удалён или недоступен боту.");
  const missing = missingPermissions(ctx, channel as GuildBasedChannel);
  if (place.messageId) {
    const message = await fetchMessage(ctx.client, place.channelId, place.messageId).catch(() => null);
    if (!message) {
      return row("missing", missing.length ? `Нет прав: ${missing.join(", ")}.` : "Сообщение удалено.");
    }
  }
  const url = place.messageId
    ? `https://discord.com/channels/${(channel as GuildBasedChannel).guild.id}/${place.channelId}/${place.messageId}`
    : null;
  if (missing.length) return { ...row("noperm", `Не хватает прав: ${missing.join(", ")}.`), url };
  return { ...row("ok"), url };
}

const idsOf = (raw: unknown) =>
  (Array.isArray(raw) ? raw : []).map(toId).filter((id): id is string => id !== null);

/** Где выложена панель. */
async function placesOf(ctx: BotContext, kind: string): Promise<Place[]> {
  const get = (key: string) => ctx.settings.getSetting(key);
  if (isButtonKind(kind) || kind === "rules") {
    return (await getPanelLocations(ctx))
      .filter((l) => l.kind === kind)
      .map((l) => ({ channelId: l.channelId, messageId: l.messageIds[0] ?? null }));
  }
  switch (kind) {
    case "bphelp": {
      const threadId = toId(await get(Setting.BP_HELP_PANEL));
      // Первое сообщение публикации форума имеет тот же ID, что и сама публикация.
      return threadId ? [{ channelId: threadId, messageId: threadId }] : [];
    }
    case "transport": {
      const channelId = toId(await get(Setting.TRANSPORT_CHANNEL));
      return channelId ? [{ channelId, messageId: toId(await get(Setting.TRANSPORT_MESSAGE)) }] : [];
    }
    case "roster":
    case "warnings":
    case "blacklist": {
      const keys: Record<string, readonly [string, string]> = {
        roster: [Setting.ROSTER_CHANNEL, Setting.ROSTER_MESSAGES],
        warnings: [Setting.WARNINGS_CHANNEL, Setting.WARNINGS_MESSAGES],
        blacklist: [Setting.BLACKLIST_CHANNEL, Setting.BLACKLIST_MESSAGES],
      };
      const [channelKey, messagesKey] = keys[kind]!;
      const channelId = toId(await get(channelKey));
      return channelId ? [{ channelId, messageId: idsOf(await get(messagesKey))[0] ?? null }] : [];
    }
    case "contracts":
      return (await contractsCtx(ctx).store.listPanels()).map((p) => ({
        channelId: p.channelId,
        messageId: p.messageId,
      }));
    case "reactionroles":
      return (await listRrPanels(ctx.db))
        .filter((p) => p.channelId)
        .map((p) => ({ channelId: p.channelId, messageId: p.messageId }));
  }
  return [];
}

/** Проверить все панели и переписать реестр для сайта. */
export async function checkPanels(ctx: BotContext): Promise<FamilyPanelRow[]> {
  const rows: FamilyPanelRow[] = [];
  for (const panel of BOT_PANELS) {
    const preview = await previewOf(ctx, panel.key);
    let places: Place[];
    try {
      places = await placesOf(ctx, panel.key);
    } catch (error) {
      rows.push({
        kind: panel.key,
        channelId: null,
        messageId: null,
        url: null,
        state: "error",
        detail: error instanceof Error ? error.message : String(error),
        preview,
      });
      continue;
    }
    if (places.length === 0) places = [{ channelId: null, messageId: null }];
    for (const [i, place] of places.entries()) {
      const row = await checkPlace(ctx, panel.key, place);
      rows.push({ ...row, preview: i === 0 ? preview : null });
    }
  }
  await replaceFamilyPanels(ctx.db, rows);
  return rows;
}

/** Опубликовать панель в канал. Возвращает строку отчёта. */
async function publishPanel(
  ctx: BotContext,
  kind: string,
  channelId: string,
  actorId: string | null,
): Promise<string> {
  const panel = BOT_PANELS.find((p) => p.key === kind)!;
  const channel = await resolveChannel(ctx.client, channelId);
  if (!channel || !("guild" in channel)) return `❌ ${panel.title}: канал не найден.`;
  try {
    if (isButtonKind(kind)) {
      const message = await sendTo(
        channel as Parameters<typeof sendTo>[0],
        panel.title,
        BUTTON_PAYLOADS[kind](),
      );
      await rememberPanel(ctx, kind, message);
      return `✅ ${panel.title}: ${message.url}`;
    }
    if (kind === "bphelp") {
      if (!(channel instanceof ForumChannel)) return `❌ ${panel.title}: нужен канал-форум.`;
      const thread = await publishBpPanel(
        channel,
        toId(await ctx.settings.getSetting(Setting.BP_HELP_PANEL)),
      );
      await ctx.settings.setSetting(Setting.BP_HELP_PANEL, BigInt(thread.id));
      return `✅ ${panel.title}: ${thread.url}`;
    }
    if (!channel.isSendable() || channel instanceof ThreadChannel) {
      return `❌ ${panel.title}: в этот канал бот не может писать.`;
    }
    if (kind === "rules") {
      const sent = await sendRulesToChannel(channel, await getRulesPayloads(ctx));
      await rememberPanel(ctx, "rules", sent);
      return `✅ ${panel.title}: ${sent[0]?.url ?? "выложены"}`;
    }
    if (kind === "transport") {
      const message = await publishTransport(ctx, channel);
      return `✅ ${panel.title}: ${message.url}`;
    }
    if (kind === "contracts") {
      const c = contractsCtx(ctx);
      // Права проверил сайт (доступ к панели бота): действие от имени того, кто нажал.
      const actor = { id: actorId ?? ctx.client.user?.id ?? "0", roleIds: new Set<string>(), isAdmin: true };
      const messageId = await spawnPanel(c, actor, channel.id);
      return `✅ ${panel.title}: https://discord.com/channels/${ctx.config.serverId}/${channel.id}/${messageId}`;
    }
  } catch (error) {
    if (error instanceof DiscordAPIError) return `❌ ${panel.title}: ${discordErrorText(error)}`;
    if (error instanceof ContractError) return `❌ ${panel.title}: ${error.message}`;
    throw error;
  }
  return `❌ ${panel.title}: эту панель публикуют иначе.`;
}

/** Выполнить задание сайта по панелям. Возвращает строки отчёта; реестр после него переписан. */
export async function runPanelJob(ctx: BotContext, job: PanelJob, actorId: string | null): Promise<string[]> {
  let lines: string[] = [];
  if (job.op === "refresh") {
    lines = await refreshAllPanels(ctx, job.kind);
  } else if (job.op === "publish") {
    lines = [await publishPanel(ctx, job.kind, job.channelId, actorId)];
  }
  if (job.op !== "check") {
    await ctx.logger.log("settings", "setting_changed", {
      actor: actorId ?? undefined,
      message: `Панели: ${lines.join(" · ").slice(0, 1500)} (на сайте)`,
    });
  }
  await checkPanels(ctx);
  return lines;
}
