/**
 * Модуль transport: бронирование транспорта семьи на срок (cogs/transport.py).
 *
 * Живое сообщение в канале (shared/transport.ts) показывает, какие машины свободны, кем заняты и до скольки.
 * Кнопки: «Забронировать» → эфемерный список свободных машин → срок; «Освободить» — свою бронь
 * (руководство — любую); «Продлить» — свою бронь, не дальше MAX_MINUTES от «сейчас».
 *
 * Планировщик раз в минуту освобождает истёкшие брони и за REMIND_MINUTES до конца напоминает в ЛС
 * с кнопками «+30 мин», «+1 ч», «Освободить». Когда человек уходит с сервера, его брони снимаются.
 *
 * Бронировать может семья (Setting.FAMILY_ROLE) и руководство; у машины можно ограничить роли.
 * Каталог, канал и лимит — /настройки → «Транспорт». Кнопки обрабатываются слушателями по custom_id
 * `vehicle:…`, поэтому работают после перезапуска.
 */
import { mskIsoformat, Setting, sliceChars } from "@shelby/core";
import {
  activeBookings,
  bookingsToRemind,
  bookVehicle,
  expiredBookings,
  extendBooking,
  getBooking,
  getVehicle,
  listVehicles,
  markBookingReminded,
  releaseBooking,
  toId,
  type VehicleBookingRow,
} from "@shelby/db";
import { getGuildMember, isManagement, type PermissionEnv } from "@shelby/discord";
import {
  ActionRowBuilder,
  DiscordAPIError,
  Events,
  MessageFlags,
  StringSelectMenuBuilder,
  type GuildMember,
  type MessageActionRowComponentBuilder,
  type MessageComponentInteraction,
  type PartialGuildMember,
  type User,
} from "discord.js";
import { reply, type RepliableInteraction } from "../framework/reply";
import { on, type BotContext, type Module } from "../framework/types";
import {
  BOOK_ID,
  canUse,
  DURATIONS,
  durationButtons,
  durationLabel,
  endsAfter,
  EXT_PICK_ID,
  EXTEND_ID,
  extendedEnd,
  FREE_PICK_ID,
  getLimit,
  MAX_MINUTES,
  PICK_ID,
  PREFIX,
  refreshPanel,
  RELEASE_ID,
  REMIND_MINUTES,
  reminderComponents,
  row,
  ts,
  vehicleTitle,
} from "../shared/transport";

const SELECT_MAX = 25;
export const REASON_TEXT: Record<string, string> = {
  self: "сам",
  expired: "срок вышел",
  staff: "руководство",
  left: "ушёл с сервера",
};

/** Бронировать может семья и руководство. */
export async function mayBook(member: GuildMember | null, env: PermissionEnv): Promise<boolean> {
  if (member === null) return false;
  if (await isManagement(member, env)) return true;
  const familyRole = toId(await env.settings.getSetting(Setting.FAMILY_ROLE));
  return familyRole !== null && member.roles.cache.has(familyRole);
}

/** Ошибка обработки кнопки или списка (_guard): лог и короткий ответ. */
async function guard(ctx: BotContext, interaction: RepliableInteraction, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const customId = "customId" in interaction ? interaction.customId : "";
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Транспорт: ${customId}`,
    });
    const text = "Ошибка при обработке. Подробности в логе ошибок.";
    try {
      if (interaction.replied || interaction.deferred)
        await interaction.followUp({ content: text, flags: MessageFlags.Ephemeral });
      else await interaction.reply({ content: text, flags: MessageFlags.Ephemeral });
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

/** Ответ на кнопку или список внутри эфемерного сообщения или ЛС: заменяет это сообщение. */
async function done(interaction: MessageComponentInteraction, text: string) {
  await interaction.update({ content: text, embeds: [], components: [] });
}

async function changed(
  ctx: BotContext,
  action: string,
  user: User | GuildMember | null,
  message: string,
  actor: User | null = null,
) {
  await ctx.logger.log("transport", action, { user, actor, message });
  const problem = await refreshPanel(ctx);
  if (problem) await ctx.logger.log("errors", "transport_panel", { message: problem });
}

async function dm(ctx: BotContext, userId: string, content: string, extra: object = {}) {
  try {
    const user = ctx.client.users.cache.get(userId) ?? (await ctx.client.users.fetch(userId));
    await user.send({ content, ...extra });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error; // закрыты ЛС
  }
}

const member = (ctx: BotContext, interaction: RepliableInteraction) =>
  getGuildMember(interaction, ctx.config.serverId);

const selectRow = (select: StringSelectMenuBuilder) =>
  new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select);

const bookingTitle = (b: { vehicleName: string; vehicleKind: string | null }) =>
  vehicleTitle({ name: b.vehicleName, kind: b.vehicleKind });

// ---------- бронь ----------

async function openBook(ctx: BotContext, interaction: MessageComponentInteraction) {
  const who = await member(ctx, interaction);
  if (!(await mayBook(who, ctx.env))) return reply(interaction, "Бронировать транспорт может только семья.");
  const mine = await activeBookings(ctx.db, interaction.user.id);
  const limit = await getLimit(ctx.settings);
  if (limit && mine.length >= limit) {
    const names = mine.map(bookingTitle).join(", ");
    return reply(interaction, `У тебя уже занято: ${names}. Сначала освободи («🔓 Освободить»).`);
  }
  const booked = new Set((await activeBookings(ctx.db)).map((b) => b.vehicleId));
  const free = (await listVehicles(ctx.db)).filter(
    (v) => v.status === "ACTIVE" && !booked.has(v.id) && canUse(v, who!),
  );
  if (free.length === 0) return reply(interaction, "Свободного транспорта сейчас нет.");
  const select = new StringSelectMenuBuilder()
    .setCustomId(PICK_ID)
    .setPlaceholder("Свободный транспорт")
    .addOptions(
      free.slice(0, SELECT_MAX).map((v) => ({
        label: sliceChars(v.name, 100),
        value: String(v.id),
        ...(v.plate ? { description: v.plate } : {}),
      })),
    );
  await interaction.reply({
    content: "Какую машину берёшь?",
    components: [selectRow(select)],
    flags: MessageFlags.Ephemeral,
  });
}

async function pickDuration(ctx: BotContext, interaction: MessageComponentInteraction, vehicleId: number) {
  const vehicle = await getVehicle(ctx.db, vehicleId);
  if (vehicle === null) return done(interaction, "Машина не найдена.");
  await interaction.update({
    content: `${vehicleTitle(vehicle)} — на сколько?`,
    components: [row(durationButtons(`${PREFIX}take:`, vehicleId))],
  });
}

async function take(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  vehicleId: number,
  minutes: number,
) {
  if (!DURATIONS.includes(minutes)) return;
  const who = await member(ctx, interaction);
  if (!(await mayBook(who, ctx.env))) return done(interaction, "Бронировать транспорт может только семья.");
  const vehicle = await getVehicle(ctx.db, vehicleId);
  if (vehicle === null || vehicle.status !== "ACTIVE")
    return done(interaction, "Эту машину сейчас нельзя взять.");
  if (!canUse(vehicle, who!)) return done(interaction, "Эта машина не для твоей роли.");
  const now = new Date();
  const endsAt = endsAfter(now, minutes);
  const [bookingId, error] = await bookVehicle(ctx.db, vehicleId, interaction.user.id, {
    endsAt,
    limit: await getLimit(ctx.settings),
    at: mskIsoformat(now),
  });
  if (error === "limit") return done(interaction, "У тебя уже занято максимум машин. Сначала освободи свою.");
  if (error === "busy") {
    return done(interaction, "Эту машину только что заняли. Нажми «🚗 Забронировать» ещё раз.");
  }
  await done(
    interaction,
    `✅ ${vehicleTitle(vehicle)} твоя до ${ts(endsAt)} (${durationLabel(minutes)}).\n` +
      `За ${REMIND_MINUTES} мин до конца напомню в ЛС. Закончил раньше — нажми «🔓 Освободить».`,
  );
  await changed(
    ctx,
    "vehicle_booked",
    interaction.user,
    `#${bookingId} ${vehicle.name} на ${durationLabel(minutes)}`,
  );
}

// ---------- освобождение ----------

async function openRelease(ctx: BotContext, interaction: MessageComponentInteraction) {
  const staff = await isManagement(await member(ctx, interaction), ctx.env);
  let rows = await activeBookings(ctx.db, staff ? null : interaction.user.id);
  if (rows.length === 0) return reply(interaction, staff ? "Сейчас ничего не занято." : "У тебя нет брони.");
  if (rows.length === 1 && rows[0]!.userId === interaction.user.id) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return doRelease(ctx, interaction, rows[0]!.id, staff, false);
  }
  // Свои — первыми (сортировка устойчивая, как sorted в Python).
  rows = [...rows].sort(
    (a, b) => Number(a.userId !== interaction.user.id) - Number(b.userId !== interaction.user.id),
  );
  const options = rows.slice(0, SELECT_MAX).map((b) => {
    const holder = interaction.guild?.members.cache.get(b.userId);
    const who = b.userId === interaction.user.id ? "твоя" : holder ? holder.displayName : b.userId;
    return { label: sliceChars(`${b.vehicleName} — ${who}`, 100), value: String(b.id) };
  });
  await interaction.reply({
    content: "Что освободить?",
    components: [
      selectRow(
        new StringSelectMenuBuilder()
          .setCustomId(FREE_PICK_ID)
          .setPlaceholder("Занятый транспорт")
          .addOptions(options),
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

/** Кнопка «Освободить» в ЛС-напоминании или выбор в списке. */
async function release(ctx: BotContext, interaction: MessageComponentInteraction, bookingId: number) {
  const staff = await isManagement(await member(ctx, interaction), ctx.env);
  await doRelease(ctx, interaction, bookingId, staff, true);
}

async function doRelease(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  bookingId: number,
  staff: boolean,
  edit: boolean,
) {
  const answer = (text: string) => (edit ? done(interaction, text) : reply(interaction, text));
  const booking = await getBooking(ctx.db, bookingId);
  if (booking === null || booking.releasedAt) return answer("Эта бронь уже снята.");
  const own = booking.userId === interaction.user.id;
  if (!own && !staff) return answer("Освободить чужую бронь может только руководство.");
  if (
    !(await releaseBooking(ctx.db, bookingId, { by: interaction.user.id, reason: own ? "self" : "staff" }))
  ) {
    return answer("Эта бронь уже снята.");
  }
  const vehicle = await getVehicle(ctx.db, booking.vehicleId);
  const name = vehicle ? vehicleTitle(vehicle) : "Машина";
  await answer(`🔓 ${name} освобождена.` + (own ? "" : ` Была у <@${booking.userId}>.`));
  if (!own) await dm(ctx, booking.userId, `🔓 Руководство освободило твою бронь: ${name}.`);
  await changed(
    ctx,
    "vehicle_released",
    ctx.client.users.cache.get(booking.userId) ?? interaction.user,
    `#${bookingId} ${vehicle ? vehicle.name : booking.vehicleId}`,
    own ? null : interaction.user,
  );
}

// ---------- продление ----------

async function openExtend(ctx: BotContext, interaction: MessageComponentInteraction) {
  const rows = await activeBookings(ctx.db, interaction.user.id);
  if (rows.length === 0) return reply(interaction, "У тебя нет брони.");
  if (rows.length === 1) {
    const b = rows[0]!;
    await interaction.reply({
      content: `${bookingTitle(b)} твоя до ${ts(b.endsAt)}. Продлить на…`,
      components: [row(durationButtons(`${PREFIX}ext:`, b.id, DURATIONS, "+"))],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  const options = rows
    .slice(0, SELECT_MAX)
    .map((b) => ({ label: sliceChars(b.vehicleName, 100), value: String(b.id) }));
  await interaction.reply({
    content: "Какую бронь продлить?",
    components: [
      selectRow(
        new StringSelectMenuBuilder()
          .setCustomId(EXT_PICK_ID)
          .setPlaceholder("Твои брони")
          .addOptions(options),
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function pickExtension(ctx: BotContext, interaction: MessageComponentInteraction, bookingId: number) {
  const booking = await getBooking(ctx.db, bookingId);
  if (booking === null || booking.releasedAt || booking.userId !== interaction.user.id) {
    return done(interaction, "Эта бронь уже снята.");
  }
  await interaction.update({
    content: `Бронь до ${ts(booking.endsAt)}. Продлить на…`,
    components: [row(durationButtons(`${PREFIX}ext:`, bookingId, DURATIONS, "+"))],
  });
}

async function extend(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  bookingId: number,
  minutes: number,
) {
  if (!DURATIONS.includes(minutes)) return;
  const booking = await getBooking(ctx.db, bookingId);
  if (booking === null || booking.releasedAt) {
    return done(interaction, "Эта бронь уже снята: забронируй машину заново.");
  }
  if (booking.userId !== interaction.user.id) return done(interaction, "Продлить можно только свою бронь.");
  const newEnd = extendedEnd(booking.endsAt, minutes, new Date());
  if (newEnd === null) {
    return done(
      interaction,
      `Так далеко нельзя: бронь не дольше ${durationLabel(MAX_MINUTES)} от текущего момента.`,
    );
  }
  if (!(await extendBooking(ctx.db, bookingId, newEnd))) {
    return done(interaction, "Эта бронь уже снята: забронируй машину заново.");
  }
  const vehicle = await getVehicle(ctx.db, booking.vehicleId);
  const name = vehicle ? vehicleTitle(vehicle) : "Машина";
  await done(interaction, `⏱ ${name} твоя до ${ts(newEnd)}.`);
  await changed(
    ctx,
    "vehicle_extended",
    interaction.user,
    `#${bookingId} ${vehicle ? vehicle.name : ""} +${durationLabel(minutes)}`,
  );
}

// ---------- уход с сервера ----------

async function onMemberRemove(ctx: BotContext, gone: GuildMember | PartialGuildMember) {
  if (gone.guild.id !== ctx.config.serverId) return;
  const rows = await activeBookings(ctx.db, gone.id);
  const released = [];
  for (const b of rows) {
    if (await releaseBooking(ctx.db, b.id, { by: null, reason: "left" })) released.push(b);
  }
  if (released.length > 0) {
    const names = released.map((b) => b.vehicleName).join(", ");
    await changed(ctx, "vehicle_released", gone as GuildMember, `${names}: ${REASON_TEXT.left}`);
  }
}

// ---------- планировщик ----------

export async function runSchedule(ctx: BotContext, now: Date): Promise<void> {
  const nowIso = mskIsoformat(now);
  const expired: VehicleBookingRow[] = [];
  for (const booking of await expiredBookings(ctx.db, nowIso)) {
    if (await releaseBooking(ctx.db, booking.id, { by: null, reason: "expired", at: nowIso }))
      expired.push(booking);
  }
  for (const booking of expired) {
    const vehicle = await getVehicle(ctx.db, booking.vehicleId);
    const name = vehicle ? vehicleTitle(vehicle) : "Машина";
    await dm(ctx, booking.userId, `⌛ Бронь закончилась: ${name} снова свободна.`);
    await ctx.logger.log("transport", "vehicle_expired", {
      user: ctx.client.users.cache.get(booking.userId) ?? null,
      message: `#${booking.id} ${vehicle ? vehicle.name : booking.vehicleId}`,
    });
  }
  if (expired.length > 0) {
    const problem = await refreshPanel(ctx);
    if (problem) await ctx.logger.log("errors", "transport_panel", { message: problem });
  }

  const soon = mskIsoformat(new Date(now.getTime() + REMIND_MINUTES * 60_000));
  for (const booking of await bookingsToRemind(ctx.db, soon)) {
    if (!(await markBookingReminded(ctx.db, booking.id))) continue;
    const vehicle = await getVehicle(ctx.db, booking.vehicleId);
    const name = vehicle ? vehicleTitle(vehicle) : "Машина";
    await dm(ctx, booking.userId, `⏰ Бронь ${name} заканчивается в ${ts(booking.endsAt)}. Продлить?`, {
      components: reminderComponents(booking.id),
    });
  }
}

/** Числа после действия: `take:3:60` → ["take", [3, 60]]; не числа — null. */
export function parseAction(customId: string): [string, number[]] | null {
  const [action, ...args] = customId.slice(PREFIX.length).split(":");
  if (args.length === 0 || !args.every((a) => /^\d+$/.test(a))) return null;
  return [action!, args.map(Number)];
}

export const transportModule: Module = {
  name: "transport",
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        if (customId === BOOK_ID) return guard(ctx, interaction, () => openBook(ctx, interaction));
        if (customId === RELEASE_ID) return guard(ctx, interaction, () => openRelease(ctx, interaction));
        if (customId === EXTEND_ID) return guard(ctx, interaction, () => openExtend(ctx, interaction));
        const parsed = parseAction(customId);
        if (parsed === null) return;
        const [action, nums] = parsed;
        if (action === "take" && nums.length === 2) {
          await guard(ctx, interaction, () => take(ctx, interaction, nums[0]!, nums[1]!));
        } else if (action === "ext" && nums.length === 2) {
          await guard(ctx, interaction, () => extend(ctx, interaction, nums[0]!, nums[1]!));
        } else if (action === "rel" && nums.length === 1) {
          await guard(ctx, interaction, () => release(ctx, interaction, nums[0]!));
        }
      },
    },
    {
      kind: "select",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        const values = (interaction as unknown as { values?: string[] }).values ?? [];
        if (!customId.startsWith(PREFIX) || values.length === 0 || !/^\d+$/.test(values[0]!)) return;
        const value = Number(values[0]);
        if (customId === PICK_ID) await guard(ctx, interaction, () => pickDuration(ctx, interaction, value));
        else if (customId === FREE_PICK_ID)
          await guard(ctx, interaction, () => release(ctx, interaction, value));
        else if (customId === EXT_PICK_ID)
          await guard(ctx, interaction, () => pickExtension(ctx, interaction, value));
      },
    },
  ],
  events: [
    on(Events.GuildMemberRemove, "on_member_remove", (ctx, gone: GuildMember | PartialGuildMember) =>
      onMemberRemove(ctx, gone),
    ),
  ],
  loops: [
    {
      cog: "Transport",
      name: "scheduler",
      intervalMs: 60_000,
      run: async (ctx) => {
        try {
          await runSchedule(ctx, new Date());
        } catch (error) {
          await ctx.logger.logException("event_error", error, { message: "Планировщик транспорта" });
        }
      },
    },
  ],
};
