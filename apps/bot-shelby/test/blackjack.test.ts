/** Блэкджек (П10): итог стола с выплатами, сроки столов, начисления SCoin, сообщение стола. */
import type { BlackjackState } from "@shelby/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  changes: [] as [string, number, string][],
  tables: new Map<number, Record<string, unknown>>(),
  accrued: [] as [number, string][],
  lastGame: [] as string[],
}));
vi.mock("@shelby/db", async (orig) => ({
  ...(await orig<object>()),
  changeScoin: async (_: unknown, userId: string, delta: number, kind: string) => {
    db.changes.push([userId, delta, kind]);
    return 0;
  },
  setScoinLastGame: async (_: unknown, ids: string[]) => void db.lastGame.push(...ids),
  updateBlackjackTable: async (_: unknown, id: number, v: Record<string, unknown>) =>
    void db.tables.set(id, { ...db.tables.get(id), ...v }),
  activeBlackjackTables: async () =>
    [...db.tables.values()].filter((t) => t.status === "waiting" || t.status === "playing"),
  getBlackjackTable: async (_: unknown, id: number) => db.tables.get(id) ?? null,
  accrueScoin: async (_: unknown, amount: number, kind: string) => {
    db.accrued.push([amount, kind]);
    return 3;
  },
}));

const { finishTable, runAccruals, tickTables } = await import("../src/modules/blackjack");
const { tablePayload } = await import("../src/shared/blackjack");

function ctx(settings: Record<string, unknown> = {}) {
  const logs: string[] = [];
  return {
    c: {
      db: {},
      settings: {
        getSetting: async (k: string) => settings[k],
        setSetting: async (k: string, v: unknown) => void (settings[k] = v),
      },
      client: { channels: { fetch: async () => null } },
      logger: { log: async (_c: string, a: string) => void logs.push(a) },
    } as never,
    logs,
    settings,
  };
}

beforeEach(() => {
  db.changes = [];
  db.tables.clear();
  db.accrued = [];
  db.lastGame = [];
});

describe("finishTable", () => {
  it("выплаты: победа ×2, ничья — возврат, проигрыш — ничего", async () => {
    const state: BlackjackState = {
      deck: ["2♠"],
      dealer: ["10♦", "8♣"],
      seats: [
        { userId: "1", bet: 10, cards: ["10♠", "10♥"], state: "stood" },
        { userId: "2", bet: 20, cards: ["10♣", "8♥"], state: "stood" },
        { userId: "3", bet: 30, cards: ["10♣", "7♥"], state: "stood" },
      ],
    };
    const row = { id: 7, channelId: "1", messageId: null } as never;
    db.tables.set(7, { id: 7, status: "playing" });
    const { c, logs } = ctx();
    await finishTable(c, row, state);
    expect(db.changes).toEqual([
      ["1", 20, "payout"],
      ["2", 20, "refund"],
    ]);
    expect(db.lastGame).toEqual(["1", "2", "3"]);
    expect(db.tables.get(7)!.status).toBe("finished");
    expect(logs).toEqual(["blackjack_played"]);
  });
});

describe("tickTables", () => {
  it("сбор закончился — раздача; время ходов вышло — итог", async () => {
    const seats = [{ userId: "1", bet: 10, cards: [], state: "playing" }];
    db.tables.set(1, {
      id: 1,
      channelId: "1",
      messageId: null,
      status: "waiting",
      deadlineAt: "2026-12-17T10:00:00.000Z",
      state: JSON.stringify({ deck: [], dealer: [], seats }),
    });
    const { c } = ctx();
    await tickTables(c, new Date("2026-12-17T10:00:01Z"));
    const t = db.tables.get(1)!;
    expect(["playing", "finished"]).toContain(t.status);
    if (t.status === "playing") {
      await tickTables(c, new Date(Date.parse(t.deadlineAt as string) + 1000));
      expect(db.tables.get(1)!.status).toBe("finished");
    }
  });
});

describe("runAccruals", () => {
  it("понедельник после 12:00 — оба начисления, повтор не начисляет", async () => {
    const { c, settings } = ctx({ blackjack: { daily_amount: 100, weekly_amount: 500 } });
    const now = new Date("2026-12-21T09:30:00Z");
    await runAccruals(c, now);
    expect(db.accrued).toEqual([
      [100, "daily"],
      [500, "weekly"],
    ]);
    expect(settings.scoin_accruals_sent).toEqual({ daily: "2026-12-21", weekly: "2026-12-21" });
    await runAccruals(c, now);
    expect(db.accrued).toHaveLength(2);
  });
});

describe("tablePayload", () => {
  it("набор — кнопки присоединиться/начать; игра — скрытая карта дилера", () => {
    const state: BlackjackState = {
      deck: [],
      dealer: ["K♦", "7♣"],
      seats: [{ userId: "1", bet: 10, cards: ["10♠", "6♥"], state: "playing" }],
    };
    const wait = tablePayload(3, "waiting", { ...state, dealer: [] }, { deadline: null, maxPlayers: 2 });
    expect(wait.components[0]!.components.map((b) => (b.data as { custom_id: string }).custom_id)).toEqual([
      "bj:join:3",
      "bj:start:3",
      "bj:leave:3",
    ]);
    const play = tablePayload(3, "playing", state, { deadline: null, maxPlayers: 2 });
    expect(play.embeds[0]!.data.description).toContain("`K♦` `🂠`");
    expect(play.embeds[0]!.data.description).not.toContain("7♣");
  });
});
