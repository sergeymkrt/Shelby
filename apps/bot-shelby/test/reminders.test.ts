/** Модуль напоминаний (П9): отправка по расписанию и напоминания о контрактах. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  due: [] as Record<string, unknown>[],
  claimed: [] as [number, string | null][],
  finished: [] as [number, string | null][],
}));
vi.mock("@shelby/db", async (orig) => ({
  ...(await orig<object>()),
  dueReminders: async () => db.due,
  claimReminder: async (_: unknown, row: { id: number }, next: string | null) => {
    db.claimed.push([row.id, next]);
    return true;
  },
  finishReminder: async (_: unknown, id: number, error: string | null) => {
    db.finished.push([id, error]);
  },
}));

const { runContractReminders, runReminders } = await import("../src/modules/reminders");

function ctx(settings: Record<string, unknown> = {}) {
  const sent: unknown[] = [];
  const logs: [string, string][] = [];
  const channel = { isSendable: () => true, send: async (p: unknown) => void sent.push(p) };
  const c = {
    db: {},
    settings: {
      getSetting: async (k: string) => settings[k],
      setSetting: async (k: string, v: unknown) => void (settings[k] = v),
    },
    client: {
      channels: { fetch: async (id: string) => (id === "100000000000000001" ? channel : null) },
      users: { fetch: async () => ({ send: async (p: unknown) => void sent.push(p) }) },
    },
    logger: { log: async (cat: string, action: string) => void logs.push([cat, action]) },
  };
  return { c: c as never, sent, logs, settings };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: 1,
  title: "Сбор",
  text: "Через час",
  color: null,
  target: "channel",
  channelId: "100000000000000001",
  userId: null,
  mentionRoles: '["200000000000000002"]',
  mentionUsers: null,
  schedule: '{"kind":"daily","time":"20:00"}',
  enabled: 1,
  nextAt: "2026-12-17T17:00:00.000Z",
  ...over,
});

describe("runReminders", () => {
  beforeEach(() => {
    db.due = [];
    db.claimed = [];
    db.finished = [];
  });
  it("отправляет с упоминанием и переносит на завтра", async () => {
    db.due = [row()];
    const { c, sent, logs } = ctx();
    expect(await runReminders(c, new Date("2026-12-17T17:00:10Z"))).toBe(1);
    expect(db.claimed).toEqual([[1, "2026-12-18T17:00:00.000Z"]]);
    expect(sent[0]).toMatchObject({
      content: "<@&200000000000000002>",
      allowedMentions: { roles: ["200000000000000002"] },
    });
    expect(db.finished).toEqual([[1, null]]);
    expect(logs).toEqual([["reminders", "reminder_sent"]]);
  });
  it("пропущенное больше часа не шлёт, нет канала — ошибка", async () => {
    db.due = [row(), row({ id: 2, channelId: "100000000000000009", nextAt: "2026-12-17T18:59:00.000Z" })];
    const { c, sent, logs } = ctx();
    expect(await runReminders(c, new Date("2026-12-17T19:00:00Z"))).toBe(0);
    expect(sent).toHaveLength(0);
    expect(db.finished[0]![1]).toMatch(/пропущено/);
    expect(db.finished[1]![1]).toMatch(/канал не найден/);
    expect(logs).toEqual([["errors", "reminder_error"]]);
  });
});

describe("runContractReminders", () => {
  it("за 24 часа до дедлайна в канал отчётов, без повтора", async () => {
    const { c, sent, settings } = ctx({
      contract_reminders: { enabled: true, weekday: 7, time: "20:00", before: [24, 2] },
      contracts: { report_channel_id: "100000000000000001" },
      contract_reminders_sent: "2026-12-19T16:59:00.000Z",
    });
    expect(await runContractReminders(c, new Date("2026-12-19T17:00:10Z"))).toBe(1);
    expect(JSON.stringify(sent[0])).toContain("24 ч");
    expect(settings.contract_reminders_sent).toBe("2026-12-19T17:00:10.000Z");
    expect(await runContractReminders(c, new Date("2026-12-19T17:00:40Z"))).toBe(0);
  });
});
