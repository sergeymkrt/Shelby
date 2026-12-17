/** Блэкджек и SCoin (П10): очки, дилер, выплаты, настройки, начисления. */
import { describe, expect, it } from "vitest";
import {
  type BlackjackState,
  type Card,
  checkBlackjackSettings,
  deal,
  dueAccruals,
  finish,
  handValue,
  hit,
  newDeck,
  parseBlackjack,
  settle,
} from "../src/blackjack";

describe("очки", () => {
  it("туз — 11 или 1", () => {
    expect(handValue(["A♠", "K♥"])).toEqual({ total: 21, soft: true });
    expect(handValue(["A♠", "A♥", "9♦"])).toEqual({ total: 21, soft: true });
    expect(handValue(["A♠", "K♥", "5♦"])).toEqual({ total: 16, soft: false });
    expect(handValue(["10♠", "Q♥", "2♦"]).total).toBe(22);
  });
  it("колода: 52 разные карты", () => {
    const d = newDeck(() => 0.5);
    expect(new Set(d).size).toBe(52);
  });
});

describe("выплаты", () => {
  it("победа 1:1, блэкджек 3:2 вниз, ничья — возврат", () => {
    expect(settle(["10♠", "9♥"], ["10♦", "8♣"], 100)).toEqual({ outcome: "win", payout: 200 });
    expect(settle(["A♠", "K♥"], ["10♦", "9♣"], 25)).toEqual({ outcome: "blackjack", payout: 25 + 37 });
    expect(settle(["10♠", "8♥"], ["10♦", "8♣"], 100)).toEqual({ outcome: "push", payout: 100 });
    expect(settle(["A♠", "K♥"], ["A♦", "Q♣"], 100)).toEqual({ outcome: "push", payout: 100 });
    expect(settle(["10♠", "9♥", "A♦"], ["A♦", "Q♣"], 100)).toEqual({ outcome: "lose", payout: 0 });
    expect(settle(["10♠", "9♥", "5♦"], ["10♦", "6♣", "9♠"], 100)).toEqual({ outcome: "bust", payout: 0 });
    expect(settle(["10♠", "7♥"], ["10♦", "6♣", "9♠"], 100)).toEqual({ outcome: "win", payout: 200 });
  });
});

describe("стол", () => {
  it("раздача, ход, дилер до 17, итог у всех", () => {
    const state: BlackjackState = {
      deck: [],
      dealer: [],
      seats: [
        { userId: "1", bet: 10, cards: [], state: "playing" },
        { userId: "2", bet: 20, cards: [], state: "playing" },
      ],
    };
    let r = 0.1;
    const rnd = () => (r = ((r * 9301 + 49297) % 233280) / 233280);
    deal(state, rnd);
    expect(state.dealer).toHaveLength(2);
    expect(state.seats.every((s) => s.cards.length === 2)).toBe(true);
    const seat = state.seats[0]!;
    if (seat.state === "playing") hit(state, seat, rnd);
    finish(state, rnd);
    expect(state.seats.every((s) => s.outcome !== undefined)).toBe(true);
    if (state.seats.some((s) => s.state !== "bust"))
      expect(handValue(state.dealer).total).toBeGreaterThanOrEqual(17);
  });
  it("все перебрали — дилер не добирает", () => {
    const deck: Card[] = ["5♠"];
    const state: BlackjackState = {
      deck,
      dealer: ["10♦", "2♣"],
      seats: [{ userId: "1", bet: 10, cards: ["10♠", "9♥", "5♦"], state: "bust" }],
    };
    finish(state);
    expect(state.dealer).toEqual(["10♦", "2♣"]);
    expect(state.seats[0]!.payout).toBe(0);
  });
});

describe("настройки и начисления", () => {
  it("по умолчанию и проверка ставок", () => {
    expect(parseBlackjack(undefined)).toMatchObject({ start_balance: 1000, enabled: false, max_players: 5 });
    expect(parseBlackjack({ min_bet: 500, max_bet: 100 }).max_bet).toBe(500);
    expect(checkBlackjackSettings({ min_bet: 500, max_bet: 100 })).toMatch(/больше/);
    expect(checkBlackjackSettings({ min_bet: 5 })).toBeNull();
  });
  it("в один день — оба начисления, по разу", () => {
    const s = { daily_time: "12:00", weekly_day: 1, weekly_time: "12:00" };
    // 21.12.2026 — понедельник, 12:30 МСК
    const now = new Date("2026-12-21T09:30:00Z");
    expect(dueAccruals(s, {}, now, "Europe/Moscow")).toEqual({
      day: "2026-12-21",
      daily: true,
      weekly: true,
    });
    expect(dueAccruals(s, { daily: "2026-12-21", weekly: "2026-12-21" }, now, "Europe/Moscow")).toMatchObject(
      { daily: false, weekly: false },
    );
    expect(dueAccruals(s, {}, new Date("2026-12-21T08:00:00Z"), "Europe/Moscow")).toMatchObject({
      daily: false,
      weekly: false,
    });
    expect(dueAccruals(s, {}, new Date("2026-12-22T09:30:00Z"), "Europe/Moscow")).toMatchObject({
      daily: true,
      weekly: false,
    });
  });
});

describe("задание боту: анонсы игр", async () => {
  const { parseFamilyBotJob } = await import("../src/site/family");
  it("принимает только корректные действия", () => {
    const job = parseFamilyBotJob({
      changes: [],
      effects: [],
      games: [
        { op: "announce", gameId: 1, startsAt: "2026-12-20T18:00:00+03:00", extra: "" },
        { op: "cancel", eventId: 2 },
        { op: "reschedule", eventId: 3, startsAt: "завтра" },
        { op: "drop", eventId: 4 },
        { op: "refresh", eventId: 5 },
        { op: "refresh", eventId: 0 },
      ],
    });
    expect(job.games).toEqual([
      { op: "announce", gameId: 1, startsAt: "2026-12-20T18:00:00+03:00", extra: null },
      { op: "cancel", eventId: 2 },
      { op: "refresh", eventId: 5 },
    ]);
  });
});

describe("состояние бота и обслуживание", async () => {
  const { isBotOnline, parseBotStatus, parseFamilyBotJob } = await import("../src/site");
  it("снимок старше трёх минут — бот не отвечает", () => {
    const s = parseBotStatus({ at: "2026-12-17T10:00:00.000Z", modules: { loaded: 3, failed: ["x"] } });
    expect(s).toMatchObject({ modules: { loaded: 3, failed: ["x"] }, ping: null });
    expect(isBotOnline(s, new Date("2026-12-17T10:02:00Z"))).toBe(true);
    expect(isBotOnline(s, new Date("2026-12-17T10:04:00Z"))).toBe(false);
    expect(parseBotStatus({ at: "вчера" })).toBeNull();
  });
  it("задание обслуживания: только известные действия, без повторов", () => {
    expect(
      parseFamilyBotJob({ changes: [], effects: [], maintenance: ["reload", "reload", "format c:"] })
        .maintenance,
    ).toEqual(["reload"]);
  });
});
