/**
 * Где выложены панели без своего ключа места (Setting.PANEL_MESSAGES). Отдельно от shared/panels.ts,
 * чтобы места публикации (модули) могли запоминать панель без циклического импорта.
 */
import { Setting } from "@shelby/core";
import { toId } from "@shelby/db";
import type { Message } from "discord.js";
import type { BotContext } from "../framework/types";

export const BUTTON_PANEL_KINDS = [
  "verification",
  "suggestions",
  "casefiles",
  "changerequests",
  "tasks",
  "promotions",
  "blackjack",
] as const;
export type ButtonPanelKind = (typeof BUTTON_PANEL_KINDS)[number];
export type PanelKind = ButtonPanelKind | "rules";

export interface PanelLocation {
  kind: PanelKind;
  channelId: string;
  /** Панель правил — несколько сообщений, остальные — одно. */
  messageIds: string[];
}

const isKind = (kind: unknown): kind is PanelKind =>
  kind === "rules" || (BUTTON_PANEL_KINDS as readonly unknown[]).includes(kind);

export function parseLocations(raw: unknown): PanelLocation[] {
  if (!Array.isArray(raw)) return [];
  const result: PanelLocation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { kind, channel_id: channel, message_ids: messages } = item as Record<string, unknown>;
    const channelId = toId(channel);
    const messageIds = (Array.isArray(messages) ? messages : [])
      .map(toId)
      .filter((id): id is string => id !== null);
    if (isKind(kind) && channelId && messageIds.length > 0) result.push({ kind, channelId, messageIds });
  }
  return result;
}

export async function getPanelLocations(ctx: Pick<BotContext, "settings">): Promise<PanelLocation[]> {
  return parseLocations(await ctx.settings.getSetting(Setting.PANEL_MESSAGES, []));
}

export async function saveLocations(
  ctx: Pick<BotContext, "settings">,
  locations: PanelLocation[],
): Promise<void> {
  await ctx.settings.setSetting(
    Setting.PANEL_MESSAGES,
    locations.map((l) => ({
      kind: l.kind,
      channel_id: BigInt(l.channelId),
      message_ids: l.messageIds.map((id) => BigInt(id)),
    })),
  );
}

/** Добавляет места к сохранённым. Панель правил в канале одна: новая заменяет прежнюю в том же канале. */
export function mergeLocations(stored: PanelLocation[], added: PanelLocation[]): PanelLocation[] {
  let result = [...stored];
  for (const location of added) {
    if (location.kind === "rules") {
      result = result.filter((l) => !(l.kind === "rules" && l.channelId === location.channelId));
    } else if (result.some((l) => l.messageIds.includes(location.messageIds[0]!))) {
      continue;
    }
    result.push(location);
  }
  return result;
}

/** Запомнить только что выложенную панель. Ошибку не бросает: панель уже выложена, это вторично. */
export async function rememberPanel(
  ctx: Pick<BotContext, "settings">,
  kind: PanelKind,
  messages: Message | Message[],
): Promise<void> {
  const list = Array.isArray(messages) ? messages : [messages];
  if (list.length === 0) return;
  const location = { kind, channelId: list[0]!.channelId, messageIds: list.map((m) => m.id) };
  try {
    await saveLocations(ctx, mergeLocations(await getPanelLocations(ctx), [location]));
  } catch {
    // не запомнили — /панели-обновить найдёт её поиском
  }
}
