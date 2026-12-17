/**
 * Модуль blackjack: блэкджек на SCoin против дилера-бота (веб-панель → «Развлечения»). Новый модуль,
 * в старом боте его не было. Команд нет: игру запускают кнопкой на панели «Блэкджек», настройки и правку
 * балансов делают на сайте.
 *
 * «Сыграть» → ставка в форме → стол в канале. Можно начать одному или подождать других (до `max_players`,
 * сбор — 30 секунд или кнопка ведущего). Ставки списываются сразу, выигрыш начисляется после хода дилера.
 * Стол хранится в `blackjack_tables`: после перезапуска бот доигрывает его по `deadline_at` (кто не успел
 * походить за 60 секунд — останавливается). Начисления SCoin — раз в минуту по часовому поясу сервера.
 */
import {
  allDone,
  type BlackjackSeat,
  type BlackjackSettings,
  type BlackjackState,
  createConsoleLog,
  deal,
  dueAccruals,
  finish,
  formatScoin,
  hit,
  OUTCOME_LABELS,
  parseAccrualsSent,
  parseBlackjack,
  parseBlackjackState,
  Setting,
  WEEKDAY_LABELS,
} from "@shelby/core";
import {
  accrueScoin,
  activeBlackjackTables,
  type BlackjackTableRow,
  changeScoin,
  createBlackjackTable,
  ensureScoinAccount,
  getBlackjackTable,
  getScoinAccount,
  ScoinShortage,
  setScoinLastGame,
  updateBlackjackTable,
} from "@shelby/db";
import { editMessage, fetchMessage, infoEmbed } from "@shelby/discord";
import { DiscordAPIError, MessageFlags, type MessageComponentInteraction } from "discord.js";
import { showModal } from "../framework/modals";
import type { BotContext, Module } from "../framework/types";
import { BJ_BALANCE_ID, BJ_PLAY_ID, BJ_PREFIX, tablePayload, type TableStatus } from "../shared/blackjack";
import { serverTimezone } from "./reminders";

const log = createConsoleLog("shelby");
/** Сбор игроков за столом. */
export const GATHER_MS = 30_000;
/** Время на ходы; кто не успел — останавливается. */
export const TURN_MS = 60_000;

export async function blackjackSettings(ctx: BotContext): Promise<BlackjackSettings> {
  return parseBlackjack(await ctx.settings.getSetting(Setting.BLACKJACK));
}

// Один стол — одно изменение за раз (бот работает в одной реплике).
const locks = new Map<number, Promise<unknown>>();
async function withLock<T>(id: number, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(id, tail);
  try {
    return await run;
  } finally {
    if (locks.get(id) === tail) locks.delete(id);
  }
}

const ephemeral = (i: MessageComponentInteraction, content: string) =>
  i.reply({ content, flags: MessageFlags.Ephemeral });

const stateOf = (row: BlackjackTableRow): BlackjackState =>
  parseBlackjackState(JSON.parse(row.state)) ?? { deck: [], dealer: [], seats: [] };

async function render(
  ctx: BotContext,
  row: Pick<BlackjackTableRow, "id" | "channelId" | "messageId">,
  status: TableStatus,
  state: BlackjackState,
  deadline: Date | null,
): Promise<void> {
  if (!row.messageId) return;
  const s = await blackjackSettings(ctx);
  const message = await fetchMessage(ctx.client, row.channelId, row.messageId).catch(() => null);
  if (!message) return;
  await editMessage(message, tablePayload(row.id, status, state, { deadline, maxPlayers: s.max_players }));
}

async function save(
  ctx: BotContext,
  row: BlackjackTableRow,
  status: TableStatus,
  state: BlackjackState,
  deadline: Date | null,
): Promise<void> {
  await updateBlackjackTable(ctx.db, row.id, {
    status,
    state: JSON.stringify(state),
    deadlineAt: deadline?.toISOString() ?? null,
  });
  try {
    await render(ctx, row, status, state, deadline);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
}

/** Раздать и начать ходы; у всех блэкджек — сразу итог. */
export async function startTable(
  ctx: BotContext,
  row: BlackjackTableRow,
  state: BlackjackState,
  now = new Date(),
) {
  deal(state);
  if (allDone(state)) return finishTable(ctx, row, state, now);
  await save(ctx, row, "playing", state, new Date(now.getTime() + TURN_MS));
}

/** Ход дилера, выплаты, итог в сообщении и лог. */
export async function finishTable(
  ctx: BotContext,
  row: BlackjackTableRow,
  state: BlackjackState,
  now = new Date(),
) {
  finish(state);
  for (const s of state.seats) {
    if (!s.payout) continue;
    await changeScoin(
      ctx.db,
      s.userId,
      s.payout,
      s.outcome === "push" ? "refund" : "payout",
      `Стол #${row.id}: ${OUTCOME_LABELS[s.outcome!]}`,
      null,
      now,
    );
  }
  await setScoinLastGame(
    ctx.db,
    state.seats.map((s) => s.userId),
    now,
  );
  await save(ctx, row, "finished", state, null);
  await ctx.logger.log("games", "blackjack_played", {
    message: `Стол #${row.id}: ${state.seats
      .map(
        (s) =>
          `<@${s.userId}> ${formatScoin(s.bet)} → ${OUTCOME_LABELS[s.outcome!]}${s.payout ? ` +${s.payout}` : ""}`,
      )
      .join("; ")}`,
  });
}

/** Закрыть стол без игры: вернуть ставки. */
async function cancelTable(ctx: BotContext, row: BlackjackTableRow, state: BlackjackState) {
  for (const s of state.seats) await changeScoin(ctx.db, s.userId, s.bet, "refund", `Стол #${row.id} закрыт`);
  await save(ctx, row, "cancelled", state, null);
}

/** Почему человек сейчас не может сесть за стол (или null). */
async function cannotPlay(
  ctx: BotContext,
  s: BlackjackSettings,
  userId: string,
  channel: { id: string; parentId?: string | null },
  now: Date,
): Promise<string | null> {
  if (!s.enabled) return "Блэкджек сейчас выключен.";
  if (s.channels.length && !s.channels.includes(channel.id) && !s.channels.includes(channel.parentId ?? ""))
    return `Играть можно только в ${s.channels.map((c) => `<#${c}>`).join(", ")}.`;
  for (const t of await activeBlackjackTables(ctx.db))
    if (stateOf(t).seats.some((x) => x.userId === userId)) return `Ты уже за столом #${t.id}.`;
  const acc = await getScoinAccount(ctx.db, userId);
  if (acc?.lastGameAt && s.cooldown_sec) {
    const left = Date.parse(acc.lastGameAt) + s.cooldown_sec * 1000 - now.getTime();
    if (left > 0) return `Следующая игра через ${Math.ceil(left / 1000)} сек.`;
  }
  return null;
}

/** Форма ставки; onBet получает целую ставку в пределах настроек. */
async function askBet(
  ctx: BotContext,
  i: MessageComponentInteraction,
  s: BlackjackSettings,
  balance: number,
  onBet: (
    submitted: Parameters<Parameters<typeof showModal>[2]["onSubmit"]>[0],
    bet: number,
  ) => Promise<void>,
) {
  await showModal(ctx, i, {
    owner: "BlackjackBet",
    title: "Ставка",
    fields: [
      {
        customId: "bet",
        label: `Ставка: ${s.min_bet}–${Math.min(s.max_bet, balance)} (у тебя ${balance})`.slice(0, 45),
        maxLength: 9,
        value: String(Math.min(s.min_bet * 10, s.max_bet, balance)),
      },
    ],
    onSubmit: async (submitted) => {
      const bet = Number(submitted.fields.getTextInputValue("bet").replace(/\s/g, ""));
      if (!Number.isInteger(bet) || bet < s.min_bet || bet > s.max_bet) {
        await submitted.reply({
          content: `Ставка — целое число от ${s.min_bet} до ${s.max_bet}.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await onBet(submitted, bet);
    },
  });
}

async function onPlay(ctx: BotContext, i: MessageComponentInteraction) {
  const s = await blackjackSettings(ctx);
  const channel = {
    id: i.channelId,
    parentId: i.channel && "parentId" in i.channel ? i.channel.parentId : null,
  };
  const why = await cannotPlay(ctx, s, i.user.id, channel, new Date());
  if (why) return void (await ephemeral(i, why));
  const acc = await ensureScoinAccount(ctx.db, i.user.id, s.start_balance);
  if (acc.balance < s.min_bet)
    return void (await ephemeral(
      i,
      `Не хватает SCoin: у тебя ${formatScoin(acc.balance)}, ставка от ${s.min_bet}.`,
    ));
  await askBet(ctx, i, s, acc.balance, async (submitted, bet) => {
    const again = await cannotPlay(ctx, s, i.user.id, channel, new Date());
    if (again) return void (await submitted.reply({ content: again, flags: MessageFlags.Ephemeral }));
    const state: BlackjackState = {
      deck: [],
      dealer: [],
      seats: [{ userId: i.user.id, bet, cards: [], state: "playing" }],
    };
    const solo = s.max_players === 1;
    const deadline = new Date(Date.now() + GATHER_MS);
    const id = await createBlackjackTable(ctx.db, {
      channelId: i.channelId,
      hostId: i.user.id,
      state: JSON.stringify(state),
      deadlineAt: solo ? null : deadline.toISOString(),
    });
    try {
      await changeScoin(ctx.db, i.user.id, -bet, "bet", `Стол #${id}`);
    } catch (error) {
      if (!(error instanceof ScoinShortage)) throw error;
      await updateBlackjackTable(ctx.db, id, { status: "cancelled" });
      return void (await submitted.reply({
        content: `Не хватает SCoin: у тебя ${formatScoin(error.balance)}.`,
        flags: MessageFlags.Ephemeral,
      }));
    }
    const target = i.channel;
    if (!target?.isSendable()) {
      await cancelTable(ctx, (await getBlackjackTable(ctx.db, id))!, state);
      return void (await submitted.reply({
        content: "В этот канал бот не может писать.",
        flags: MessageFlags.Ephemeral,
      }));
    }
    const message = await target.send(
      tablePayload(id, "waiting", state, { deadline: solo ? null : deadline, maxPlayers: s.max_players }),
    );
    await updateBlackjackTable(ctx.db, id, { messageId: message.id });
    await submitted.reply({ content: `🃏 Стол #${id}: ${message.url}`, flags: MessageFlags.Ephemeral });
    if (solo) await withLock(id, async () => startTable(ctx, (await getBlackjackTable(ctx.db, id))!, state));
  });
}

async function onJoin(ctx: BotContext, i: MessageComponentInteraction, id: number) {
  const s = await blackjackSettings(ctx);
  const row = await getBlackjackTable(ctx.db, id);
  if (!row || row.status !== "waiting") return void (await ephemeral(i, "Набор за этот стол закончен."));
  if (stateOf(row).seats.length >= s.max_players) return void (await ephemeral(i, "Стол заполнен."));
  const channel = {
    id: i.channelId,
    parentId: i.channel && "parentId" in i.channel ? i.channel.parentId : null,
  };
  const why = await cannotPlay(ctx, s, i.user.id, channel, new Date());
  if (why) return void (await ephemeral(i, why));
  const acc = await ensureScoinAccount(ctx.db, i.user.id, s.start_balance);
  if (acc.balance < s.min_bet)
    return void (await ephemeral(
      i,
      `Не хватает SCoin: у тебя ${formatScoin(acc.balance)}, ставка от ${s.min_bet}.`,
    ));
  await askBet(ctx, i, s, acc.balance, async (submitted, bet) => {
    const reply = await withLock(id, async () => {
      const fresh = await getBlackjackTable(ctx.db, id);
      if (!fresh || fresh.status !== "waiting") return "Набор за этот стол закончен.";
      const state = stateOf(fresh);
      if (state.seats.some((x) => x.userId === i.user.id)) return "Ты уже за этим столом.";
      if (state.seats.length >= s.max_players) return "Стол заполнен.";
      try {
        await changeScoin(ctx.db, i.user.id, -bet, "bet", `Стол #${id}`);
      } catch (error) {
        if (!(error instanceof ScoinShortage)) throw error;
        return `Не хватает SCoin: у тебя ${formatScoin(error.balance)}.`;
      }
      state.seats.push({ userId: i.user.id, bet, cards: [], state: "playing" });
      if (state.seats.length >= s.max_players) await startTable(ctx, fresh, state);
      else await save(ctx, fresh, "waiting", state, fresh.deadlineAt ? new Date(fresh.deadlineAt) : null);
      return `✅ Ставка ${formatScoin(bet)} принята.`;
    });
    await submitted.reply({ content: reply, flags: MessageFlags.Ephemeral });
  });
}

/** Начать (ведущий) или выйти из набора (ставка возвращается). */
async function onWaiting(
  ctx: BotContext,
  i: MessageComponentInteraction,
  id: number,
  action: "start" | "leave",
) {
  const reply = await withLock(id, async () => {
    const row = await getBlackjackTable(ctx.db, id);
    if (!row || row.status !== "waiting") return "Набор за этот стол уже закончен.";
    const state = stateOf(row);
    if (action === "start") {
      if (i.user.id !== state.seats[0]?.userId) return "Начать игру может ведущий стола.";
      await startTable(ctx, row, state);
      return null;
    }
    const seat = state.seats.find((x) => x.userId === i.user.id);
    if (!seat) return "Ты не за этим столом.";
    state.seats = state.seats.filter((x) => x !== seat);
    await changeScoin(ctx.db, seat.userId, seat.bet, "refund", `Стол #${id}: вышел до игры`);
    if (!state.seats.length) await save(ctx, row, "cancelled", state, null);
    else await save(ctx, row, "waiting", state, row.deadlineAt ? new Date(row.deadlineAt) : null);
    return `Ты вышел, ставка ${formatScoin(seat.bet)} возвращена.`;
  });
  if (reply) await ephemeral(i, reply);
  else await i.deferUpdate();
}

async function onMove(ctx: BotContext, i: MessageComponentInteraction, id: number, action: "hit" | "stand") {
  const reply = await withLock(id, async () => {
    const row = await getBlackjackTable(ctx.db, id);
    if (!row || row.status !== "playing") return "Игра за этим столом уже закончилась.";
    const state = stateOf(row);
    const seat = state.seats.find((x) => x.userId === i.user.id);
    if (!seat) return "Ты не за этим столом.";
    if (seat.state !== "playing") return "Твоя рука уже закрыта: ждём остальных.";
    if (action === "hit") hit(state, seat);
    else seat.state = "stood";
    if (allDone(state)) await finishTable(ctx, row, state);
    else await save(ctx, row, "playing", state, row.deadlineAt ? new Date(row.deadlineAt) : null);
    return null;
  });
  if (reply) await ephemeral(i, reply);
  else await i.deferUpdate();
}

async function onBalance(ctx: BotContext, i: MessageComponentInteraction) {
  const s = await blackjackSettings(ctx);
  const acc = await getScoinAccount(ctx.db, i.user.id);
  const tz = await serverTimezone(ctx);
  const lines = [
    acc
      ? `У тебя **${formatScoin(acc.balance)}**.`
      : `У тебя пока нет SCoin: при первой игре получишь ${formatScoin(s.start_balance)}.`,
  ];
  if (s.daily_amount) lines.push(`Каждый день в ${s.daily_time}: +${formatScoin(s.daily_amount)}.`);
  if (s.weekly_amount)
    lines.push(
      `Каждую неделю (${WEEKDAY_LABELS[s.weekly_day - 1]}, ${s.weekly_time}): +${formatScoin(s.weekly_amount)}.`,
    );
  if (s.daily_amount || s.weekly_amount) lines.push(`Время — ${tz}.`);
  await i.reply({ embeds: [infoEmbed("💰 SCoin", lines.join("\n"))], flags: MessageFlags.Ephemeral });
}

async function onButton(ctx: BotContext, i: MessageComponentInteraction): Promise<void> {
  const id = i.customId ?? "";
  if (!id.startsWith(BJ_PREFIX)) return;
  if (id === BJ_PLAY_ID) return onPlay(ctx, i);
  if (id === BJ_BALANCE_ID) return onBalance(ctx, i);
  const [, action, raw] = id.split(":");
  const tableId = Number(raw);
  if (!Number.isInteger(tableId) || tableId < 1) return;
  if (action === "join") return onJoin(ctx, i, tableId);
  if (action === "start" || action === "leave") return onWaiting(ctx, i, tableId, action);
  if (action === "hit" || action === "stand") return onMove(ctx, i, tableId, action);
}

/** Сроки столов: собрали игроков — раздать, вышло время ходов — остановить и посчитать. */
export async function tickTables(ctx: BotContext, now = new Date()): Promise<void> {
  for (const t of await activeBlackjackTables(ctx.db)) {
    if (!t.deadlineAt || Date.parse(t.deadlineAt) > now.getTime()) continue;
    await withLock(t.id, async () => {
      const row = await getBlackjackTable(ctx.db, t.id);
      if (!row || row.deadlineAt !== t.deadlineAt) return;
      const state = stateOf(row);
      if (row.status === "waiting") {
        if (!state.seats.length) await save(ctx, row, "cancelled", state, null);
        else await startTable(ctx, row, state, now);
      } else if (row.status === "playing") await finishTable(ctx, row, state, now);
    });
  }
}

/** Ежедневное и еженедельное начисление SCoin (в один день — оба). */
export async function runAccruals(ctx: BotContext, now = new Date()): Promise<void> {
  const s = await blackjackSettings(ctx);
  const sent = parseAccrualsSent(await ctx.settings.getSetting(Setting.SCOIN_ACCRUALS));
  const due = dueAccruals(s, sent, now, await serverTimezone(ctx));
  if (!due.daily && !due.weekly) return;
  // Сначала отметка: при сбое лучше пропустить начисление, чем начислить дважды.
  await ctx.settings.setSetting(Setting.SCOIN_ACCRUALS, {
    ...sent,
    ...(due.daily ? { daily: due.day } : {}),
    ...(due.weekly ? { weekly: due.day } : {}),
  });
  for (const [kind, amount] of [
    ["daily", due.daily ? s.daily_amount : 0],
    ["weekly", due.weekly ? s.weekly_amount : 0],
  ] as const) {
    if (!amount) continue;
    const n = await accrueScoin(ctx.db, amount, kind, now);
    await ctx.logger.log("games", "scoin_accrued", {
      message: `${kind === "daily" ? "Ежедневное" : "Еженедельное"} начисление: +${formatScoin(amount)} × ${n}`,
    });
  }
}

/** Места игроков для тестов и сайта. */
export type { BlackjackSeat };

export const blackjackModule: Module = {
  name: "blackjack",
  components: [{ kind: "button", run: (ctx, i) => onButton(ctx, i as MessageComponentInteraction) }],
  loops: [
    {
      cog: "Blackjack",
      name: "blackjack_tables",
      intervalMs: 5_000,
      run: async (ctx) => {
        try {
          await tickTables(ctx);
        } catch (error) {
          log.error("Блэкджек: сбой проверки столов", error);
        }
      },
    },
    {
      cog: "Blackjack",
      name: "scoin_accruals",
      intervalMs: 60_000,
      run: async (ctx) => {
        try {
          await runAccruals(ctx);
        } catch (error) {
          log.error("SCoin: сбой начисления", error);
        }
      },
    },
  ],
};
