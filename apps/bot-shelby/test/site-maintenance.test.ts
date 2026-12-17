/** Обслуживание с сайта (П11): задание выполняется один раз, перезапуск — сигналом после отчёта. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  jobs: [] as Record<string, unknown>[],
  finished: [] as [number, string | null, string | null][],
}));
vi.mock("@shelby/db", async (orig) => ({
  ...(await orig<object>()),
  pendingFamilyBotJobs: async () => db.jobs.splice(0),
  finishFamilyBotJob: async (
    _: unknown,
    row: { id: number },
    error: string | null,
    _now: Date,
    result: string | null,
  ) => void db.finished.push([row.id, error, result ?? null]),
}));

const { processSiteJobs, resetSiteState, runMaintenance } = await import("../src/modules/site");

const ctx = () => {
  const logs: string[] = [];
  return {
    c: {
      db: {},
      storage: null,
      logger: { log: async (_c: string, _a: string, o: { message: string }) => void logs.push(o.message) },
    } as never,
    logs,
  };
};

beforeEach(() => {
  db.jobs = [];
  db.finished = [];
  resetSiteState();
});
afterEach(() => vi.restoreAllMocks());

describe("обслуживание", () => {
  it("бэкап без хранилища — понятный отказ", async () => {
    expect(await runMaintenance(ctx().c, ["backup"])).toEqual(["❌ Бэкап: хранилище S3 не подключено."]);
  });

  it("перезапуск: отчёт в задании, потом сигнал SIGUSR2", async () => {
    vi.useFakeTimers();
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    db.jobs = [
      {
        id: 5,
        kind: "settings",
        actorId: "1",
        attempts: 0,
        job: { changes: [], effects: [], maintenance: ["restart"] },
      },
    ];
    const { c, logs } = ctx();
    expect(await processSiteJobs(c)).toBe(1);
    expect(db.finished).toEqual([[5, null, "🔄 Бот перезапускается."]]);
    expect(logs[0]).toMatch(/^Обслуживание: 🔄/);
    expect(kill).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(kill).toHaveBeenCalledWith(process.pid, "SIGUSR2");
    vi.useRealTimers();
  });
});
