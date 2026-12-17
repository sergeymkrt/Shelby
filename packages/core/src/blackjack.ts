/**
 * Блэкджек и SCoin (ТЗ веб-панели, раздел 10): правила игры, настройки панели и начисления.
 *
 * Игра против дилера-бота: у каждого игрока своя ставка и своя рука, дилер один на стол. Действия игрока —
 * «Взять карту» и «Остановиться». Дилер добирает до 17 (на любых 17 стоит). Выплаты: победа 1:1,
 * блэкджек (21 с двух карт) 3:2 с округлением вниз до целого SCoin, ничья — ставка возвращается.
 * SCoin — отдельная от баллов игровая валюта: стартовый баланс, ежедневное и еженедельное начисление.
 */
import { zonedParts } from "./reminders";

// ---------------- Карты ----------------

export const SUITS = ["♠", "♥", "♦", "♣"] as const;
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export type Card = `${(typeof RANKS)[number]}${(typeof SUITS)[number]}`;

export function newDeck(random: () => number = Math.random): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) deck.push(`${r}${s}`);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

/** Взять карту; кончилась колода — новая перемешанная. */
export function draw(deck: Card[], random: () => number = Math.random): Card {
  if (!deck.length) deck.push(...newDeck(random));
  return deck.pop()!;
}

const rankOf = (card: string) => card.slice(0, -1);

/** Очки руки: туз — 11, если не перебор, иначе 1. soft — есть туз, считанный как 11. */
export function handValue(cards: readonly string[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const r = rankOf(c);
    if (r === "A") {
      aces++;
      total += 11;
    } else total += ["J", "Q", "K"].includes(r) ? 10 : Number(r);
  }
  while (total > 21 && aces) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: readonly string[]) => cards.length === 2 && handValue(cards).total === 21;
export const isBust = (cards: readonly string[]) => handValue(cards).total > 21;

/** Дилер добирает до 17 и больше. */
export function dealerPlay(deck: Card[], dealer: Card[], random: () => number = Math.random): Card[] {
  while (handValue(dealer).total < 17) dealer.push(draw(deck, random));
  return dealer;
}

export type BlackjackOutcome = "blackjack" | "win" | "push" | "lose" | "bust";

export const OUTCOME_LABELS: Readonly<Record<BlackjackOutcome, string>> = {
  blackjack: "Блэкджек!",
  win: "Победа",
  push: "Ничья",
  lose: "Проигрыш",
  bust: "Перебор",
};

/** Итог руки против дилера и сколько вернуть на баланс (ставка уже списана). */
export function settle(
  player: readonly string[],
  dealer: readonly string[],
  bet: number,
): { outcome: BlackjackOutcome; payout: number } {
  if (isBust(player)) return { outcome: "bust", payout: 0 };
  const pbj = isBlackjack(player);
  const dbj = isBlackjack(dealer);
  if (pbj && dbj) return { outcome: "push", payout: bet };
  if (pbj) return { outcome: "blackjack", payout: bet + Math.floor((bet * 3) / 2) };
  if (dbj) return { outcome: "lose", payout: 0 };
  const p = handValue(player).total;
  const d = handValue(dealer).total;
  if (d > 21 || p > d) return { outcome: "win", payout: bet * 2 };
  if (p === d) return { outcome: "push", payout: bet };
  return { outcome: "lose", payout: 0 };
}

// ---------------- Состояние стола ----------------

export type SeatState = "playing" | "stood" | "bust" | "blackjack";

export interface BlackjackSeat {
  userId: string;
  bet: number;
  cards: Card[];
  state: SeatState;
  outcome?: BlackjackOutcome;
  payout?: number;
}

export interface BlackjackState {
  deck: Card[];
  dealer: Card[];
  seats: BlackjackSeat[];
}

/** Раздать по две карты; у кого блэкджек — сразу «стоит». */
export function deal(state: BlackjackState, random: () => number = Math.random): void {
  state.deck = newDeck(random);
  state.dealer = [];
  for (const s of state.seats) s.cards = [];
  for (let i = 0; i < 2; i++) {
    for (const s of state.seats) s.cards.push(draw(state.deck, random));
    state.dealer.push(draw(state.deck, random));
  }
  for (const s of state.seats) s.state = isBlackjack(s.cards) ? "blackjack" : "playing";
}

/** Взять карту. 21 — рука закрывается сама. */
export function hit(state: BlackjackState, seat: BlackjackSeat, random: () => number = Math.random): void {
  if (seat.state !== "playing") return;
  seat.cards.push(draw(state.deck, random));
  const v = handValue(seat.cards).total;
  if (v > 21) seat.state = "bust";
  else if (v === 21) seat.state = "stood";
}

export const allDone = (state: BlackjackState) => state.seats.every((s) => s.state !== "playing");

/** Дилер добирает (если кто-то ещё не перебрал) и считает итоги всех рук. */
export function finish(state: BlackjackState, random: () => number = Math.random): void {
  for (const s of state.seats) if (s.state === "playing") s.state = "stood";
  if (state.seats.some((s) => s.state !== "bust")) dealerPlay(state.deck, state.dealer, random);
  for (const s of state.seats) {
    const r = settle(s.cards, state.dealer, s.bet);
    s.outcome = r.outcome;
    s.payout = r.payout;
  }
}

export function parseBlackjackState(raw: unknown): BlackjackState | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Record<string, unknown>;
  if (!Array.isArray(x.deck) || !Array.isArray(x.dealer) || !Array.isArray(x.seats)) return null;
  return x as unknown as BlackjackState;
}

// ---------------- Настройки ----------------

export interface BlackjackSettings {
  enabled: boolean;
  /** Где можно играть; пусто — в любом канале с панелью. */
  channels: string[];
  min_bet: number;
  max_bet: number;
  max_players: number;
  /** Задержка между играми одного игрока, секунд. */
  cooldown_sec: number;
  start_balance: number;
  daily_amount: number;
  daily_time: string;
  weekly_amount: number;
  /** 1 — понедельник … 7 — воскресенье. */
  weekly_day: number;
  weekly_time: string;
}

export const DEFAULT_BLACKJACK: BlackjackSettings = {
  enabled: false,
  channels: [],
  min_bet: 10,
  max_bet: 1000,
  max_players: 5,
  cooldown_sec: 30,
  start_balance: 1000,
  daily_amount: 100,
  daily_time: "12:00",
  weekly_amount: 500,
  weekly_day: 1,
  weekly_time: "12:00",
};

export const MAX_TABLE_PLAYERS = 7;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const whole = (v: unknown, min: number, max: number, d: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : d;

/** Настройка `blackjack` (JSON) → значения с подстановкой по умолчанию. */
export function parseBlackjack(raw: unknown): BlackjackSettings {
  const x = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_BLACKJACK;
  const min = whole(x.min_bet, 1, 1_000_000, d.min_bet);
  return {
    enabled: x.enabled === true,
    channels: (Array.isArray(x.channels) ? x.channels : [])
      .map((v) => String(v))
      .filter((v) => /^\d{15,20}$/.test(v)),
    min_bet: min,
    max_bet: Math.max(min, whole(x.max_bet, 1, 1_000_000, d.max_bet)),
    max_players: whole(x.max_players, 1, MAX_TABLE_PLAYERS, d.max_players),
    cooldown_sec: whole(x.cooldown_sec, 0, 3600, d.cooldown_sec),
    start_balance: whole(x.start_balance, 0, 1_000_000, d.start_balance),
    daily_amount: whole(x.daily_amount, 0, 1_000_000, d.daily_amount),
    daily_time: typeof x.daily_time === "string" && TIME_RE.test(x.daily_time) ? x.daily_time : d.daily_time,
    weekly_amount: whole(x.weekly_amount, 0, 1_000_000, d.weekly_amount),
    weekly_day: whole(x.weekly_day, 1, 7, d.weekly_day),
    weekly_time:
      typeof x.weekly_time === "string" && TIME_RE.test(x.weekly_time) ? x.weekly_time : d.weekly_time,
  };
}

/** Проверка раздела целиком (после правки полей): минимальная ставка не больше максимальной. */
export function checkBlackjackSettings(raw: unknown): string | null {
  const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const n = (v: unknown, d: number) => (typeof v === "number" || typeof v === "bigint" ? Number(v) : d);
  if (n(x.min_bet, DEFAULT_BLACKJACK.min_bet) > n(x.max_bet, DEFAULT_BLACKJACK.max_bet))
    return "Минимальная ставка больше максимальной.";
  return null;
}

// ---------------- Начисления ----------------

export interface AccrualsSent {
  daily?: string;
  weekly?: string;
}

/**
 * Какие начисления пора сделать: ежедневное — после времени начисления, раз в местные сутки; еженедельное —
 * в выбранный день после своего времени. В один день могут сработать оба.
 */
export function dueAccruals(
  s: Pick<BlackjackSettings, "daily_time" | "weekly_day" | "weekly_time">,
  sent: AccrualsSent,
  now: Date,
  tz: string,
): { day: string; daily: boolean; weekly: boolean } {
  const p = zonedParts(now, tz);
  const day = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const hm = `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
  return {
    day,
    daily: sent.daily !== day && hm >= s.daily_time,
    weekly: sent.weekly !== day && p.wd === s.weekly_day && hm >= s.weekly_time,
  };
}

export function parseAccrualsSent(raw: unknown): AccrualsSent {
  const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    ...(typeof x.daily === "string" ? { daily: x.daily } : {}),
    ...(typeof x.weekly === "string" ? { weekly: x.weekly } : {}),
  };
}

// ---------------- SCoin ----------------

export const SCOIN_KINDS = {
  start: "Стартовый баланс",
  daily: "Ежедневное начисление",
  weekly: "Еженедельное начисление",
  bet: "Ставка",
  payout: "Выигрыш",
  refund: "Возврат ставки",
  admin_add: "Выдано администратором",
  admin_sub: "Списано администратором",
  admin_set: "Баланс установлен администратором",
} as const;
export type ScoinKind = keyof typeof SCOIN_KINDS;

export const formatScoin = (n: number) => `${n.toLocaleString("ru-RU")} SCoin`;
