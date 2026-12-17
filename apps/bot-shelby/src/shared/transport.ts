/**
 * Транспорт семьи: общее для modules/transport.ts и раздела «Транспорт» в /настройки (utils/transport.py
 * старого бота).
 *
 * Одно «живое» сообщение в канале: список машин со статусом (свободна / занята кем и до скольки / на ремонте)
 * и кнопки «Забронировать», «Освободить», «Продлить». Бронь всегда на срок, по его истечении машина
 * освобождается сама. Кнопки обрабатывает modules/transport.ts по префиксу custom_id `vehicle:`.
 */
import { mskIsoformat, parseIso, parseJson, Setting } from "@shelby/core";
import { activeBookings, listVehicles, toId, type Db, type SettingsStore, type VehicleRow } from "@shelby/db";
import { baseEmbed, discordErrorText, infoColor, resolveChannel } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  type Client,
  type GuildMember,
  type Message,
  type SendableChannels,
} from "discord.js";

export const PREFIX = "vehicle:";
export const BOOK_ID = "vehicle:book";
export const RELEASE_ID = "vehicle:release";
export const EXTEND_ID = "vehicle:extend";
/** Выбор машины для брони → кнопки срока vehicle:take:<машина>:<минуты>. */
export const PICK_ID = "vehicle:pick";
/** Выбор брони для освобождения. */
export const FREE_PICK_ID = "vehicle:freepick";
/** Выбор брони для продления → кнопки vehicle:ext:<бронь>:<минуты>. */
export const EXT_PICK_ID = "vehicle:extpick";

/** Сроки брони, минут. */
export const DURATIONS = [30, 60, 120, 180];
/** Дальше этого от «сейчас» бронь не продлевается. */
export const MAX_MINUTES = Math.max(...DURATIONS);
/** За сколько минут до конца напомнить в ЛС. */
export const REMIND_MINUTES = 5;
export const DEFAULT_LIMIT = 1;
export const MAX_LIMIT = 10;
export const NAME_MAX = 60;
export const KIND_MAX = 30;
export const PLATE_MAX = 20;

const KIND_EMOJI: [string[], string][] = [
  [["верт", "heli"], "🚁"],
  [["лод", "кат", "boat", "яхт"], "🚤"],
  [["мото", "байк", "bike"], "🏍️"],
  [["груз", "фур", "truck"], "🚚"],
  [["сам", "plane", "джет"], "✈️"],
];

export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} мин`;
  return `${Math.floor(minutes / 60)} ч` + (minutes % 60 ? ` ${minutes % 60} мин` : "");
}

export function kindEmoji(kind: string | null | undefined): string {
  const text = (kind ?? "").toLowerCase();
  for (const [words, emoji] of KIND_EMOJI) {
    if (words.some((word) => text.includes(word))) return emoji;
  }
  return "🚗";
}

export function vehicleTitle(row: { name: string; kind: string | null }): string {
  return `${kindEmoji(row.kind)} ${row.name}`;
}

/** int(x) из Python для значения из JSON; не число — ошибка. */
function pyInt(item: unknown): string {
  if (typeof item === "bigint") return item.toString();
  if (typeof item === "boolean") return item ? "1" : "0";
  if (typeof item === "number" && Number.isFinite(item)) return BigInt(Math.trunc(item)).toString();
  if (typeof item === "string" && /^\s*[-+]?\d+\s*$/.test(item)) return BigInt(item.trim()).toString();
  throw new TypeError("не ID");
}

/**
 * Роли, которым можно брать машину (JSON-массив в role_ids); не разобралось — пусто. Как в Python:
 * `[int(i) for i in json.loads(...)]`, у объекта перебираются ключи.
 */
export function vehicleRoles(row: Pick<VehicleRow, "roleIds">): string[] {
  try {
    const value = parseJson(row.roleIds || "[]");
    if (Array.isArray(value)) return value.map(pyInt);
    if (typeof value === "string") return Array.from(value).map(pyInt);
    if (value !== null && typeof value === "object") return Object.keys(value).map(pyInt);
    return [];
  } catch {
    return [];
  }
}

/** Ограничение машины ролями: без ролей — всем, кто может бронировать. */
export function canUse(row: Pick<VehicleRow, "roleIds">, member: Pick<GuildMember, "roles">): boolean {
  const roles = vehicleRoles(row);
  return roles.length === 0 || member.roles.cache.some((role) => roles.includes(role.id));
}

function parseTime(value: string): Date {
  const date = parseIso(value);
  if (date === null) throw new Error(`Invalid isoformat string: '${value}'`);
  return date;
}

export function endsAfter(start: Date, minutes: number): string {
  return mskIsoformat(new Date(start.getTime() + minutes * 60_000));
}

/** Новый конец брони после продления или null, если бронь вышла бы дальше MAX_MINUTES от «сейчас». */
export function extendedEnd(currentEnd: string, minutes: number, now: Date): string | null {
  const base = Math.max(parseTime(currentEnd).getTime(), now.getTime());
  const newEnd = base + minutes * 60_000;
  if (newEnd - now.getTime() > MAX_MINUTES * 60_000) return null;
  return mskIsoformat(new Date(newEnd));
}

/** Discord-метка времени: у каждого показывается в его часовом поясе, «R» обновляется сама. */
export function ts(value: string, style = "t"): string {
  return `<t:${Math.trunc(parseTime(value).getTime() / 1000)}:${style}>`;
}

export function vehicleLine(
  vehicle: Pick<VehicleRow, "name" | "kind" | "plate" | "status" | "roleIds">,
  booking: { userId: string; endsAt: string } | null | undefined,
): string {
  let title = vehicleTitle(vehicle);
  if (vehicle.plate) title += ` \`${vehicle.plate}\``;
  if (vehicle.status === "REPAIR") return `⚫ ${title} — на ремонте`;
  if (booking)
    return `🔴 ${title} — <@${booking.userId}> до ${ts(booking.endsAt)} (${ts(booking.endsAt, "R")})`;
  let line = `🟢 ${title} — свободна`;
  const roles = vehicleRoles(vehicle);
  if (roles.length > 0) line += " · " + roles.map((r) => `<@&${r}>`).join(", ");
  return line;
}

/** Срез по символам Unicode, как в Python. */
const chars = (text: string) => Array.from(text);

export async function panelPayload(db: Db, settings: Pick<SettingsStore, "getSetting">) {
  return panelView(await listVehicles(db), await activeBookings(db), await getLimit(settings));
}

/** Живой список по каталогу, активным броням и лимиту (panel_payload без запросов к базе). */
export function panelView(
  vehicles: Pick<VehicleRow, "id" | "name" | "kind" | "plate" | "status" | "roleIds">[],
  bookings: { vehicleId: number; userId: string; endsAt: string }[],
  limit: number,
) {
  const booked = new Map(bookings.map((b) => [b.vehicleId, b]));
  const lines = vehicles.map((v) => vehicleLine(v, booked.get(v.id)));
  const free = vehicles.filter((v) => v.status === "ACTIVE" && !booked.has(v.id)).length;
  let text = lines.join("\n") || "Машин пока нет: руководство добавляет их в /настройки → «Транспорт».";
  if (chars(text).length > 4000) {
    const head = chars(text).slice(0, 3990).join("");
    const cut = head.lastIndexOf("\n");
    text = (cut === -1 ? head : head.slice(0, cut)) + "\n…";
  }
  const embed = baseEmbed("🚗 Транспорт семьи", text, infoColor());
  embed.addFields({
    name: "Как брать",
    value:
      `«🚗 Забронировать» → машина → срок (${DURATIONS.map(durationLabel).join(", ")}). ` +
      `За ${REMIND_MINUTES} мин до конца бот напомнит в ЛС, по истечении машина освободится сама. ` +
      (limit ? `Одновременно — не больше ${limit}.` : ""),
    inline: false,
  });
  embed.setFooter({ text: `Свободно: ${free} из ${vehicles.length}` });
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel("Забронировать")
      .setEmoji("🚗")
      .setStyle(ButtonStyle.Success)
      .setCustomId(BOOK_ID),
    new ButtonBuilder()
      .setLabel("Освободить")
      .setEmoji("🔓")
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(RELEASE_ID),
    new ButtonBuilder()
      .setLabel("Продлить")
      .setEmoji("⏱")
      .setStyle(ButtonStyle.Primary)
      .setCustomId(EXTEND_ID),
  );
  return { embeds: [embed], components: [buttons], allowedMentions: { parse: [] } };
}

/** Лимит броней на человека (get_limit): целое из настройки, иначе DEFAULT_LIMIT. */
export async function getLimit(settings: Pick<SettingsStore, "getSetting">): Promise<number> {
  return limitFromValue(await settings.getSetting(Setting.TRANSPORT_LIMIT));
}

export function limitFromValue(value: unknown): number {
  if (typeof value === "boolean") return Number(value);
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return DEFAULT_LIMIT;
}

interface TransportEnv {
  client: Client;
  db: Db;
  settings: Pick<SettingsStore, "getSetting" | "setSetting">;
}

/** Перерисовывает сообщение со списком. Возвращает текст проблемы или null. */
export async function refreshPanel(env: TransportEnv): Promise<string | null> {
  const channelId = toId(await env.settings.getSetting(Setting.TRANSPORT_CHANNEL));
  const messageId = toId(await env.settings.getSetting(Setting.TRANSPORT_MESSAGE));
  if (!channelId || !messageId) return null;
  const channel = await resolveChannel(env.client, channelId);
  if (channel === null || !("messages" in channel)) return "канал транспорта недоступен";
  try {
    await channel.messages.edit(messageId, await panelPayload(env.db, env.settings));
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    if (error.status === 404) {
      return "сообщение со списком транспорта удалено: опубликуй его заново в /настройки → «Транспорт»";
    }
    return `не удалось обновить список транспорта: ${discordErrorText(error)}`;
  }
  return null;
}

/** Публикует список в канал и удаляет старое сообщение. */
export async function publishPanel(
  env: TransportEnv,
  channel: SendableChannels & { id: string },
): Promise<Message> {
  const message = await channel.send(await panelPayload(env.db, env.settings));
  const oldChannel = toId(await env.settings.getSetting(Setting.TRANSPORT_CHANNEL));
  const oldMessage = toId(await env.settings.getSetting(Setting.TRANSPORT_MESSAGE));
  await env.settings.setSetting(Setting.TRANSPORT_CHANNEL, BigInt(channel.id));
  await env.settings.setSetting(Setting.TRANSPORT_MESSAGE, BigInt(message.id));
  if (oldChannel && oldMessage && oldMessage !== message.id) {
    const old = await resolveChannel(env.client, oldChannel);
    if (old !== null && "messages" in old) {
      try {
        await old.messages.delete(oldMessage);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
    }
  }
  return message;
}

/** Кнопки срока: custom_id `<prefix><id>:<минуты>`. */
export function durationButtons(
  prefix: string,
  targetId: number,
  minutes: readonly number[] = DURATIONS,
  sign = "",
): ButtonBuilder[] {
  return minutes.map((m) =>
    new ButtonBuilder()
      .setLabel(sign + durationLabel(m))
      .setStyle(ButtonStyle.Primary)
      .setCustomId(`${prefix}${targetId}:${m}`),
  );
}

export const row = (buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);

export function reminderComponents(bookingId: number) {
  return [
    row([
      ...durationButtons(`${PREFIX}ext:`, bookingId, [30, 60], "+"),
      new ButtonBuilder()
        .setLabel("Освободить")
        .setEmoji("🔓")
        .setStyle(ButtonStyle.Secondary)
        .setCustomId(`${PREFIX}rel:${bookingId}`),
    ]),
  ];
}
