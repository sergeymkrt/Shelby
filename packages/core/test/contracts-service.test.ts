/** Доменная логика контрактов на поддельном хранилище: права, подача, рассмотрение, выплата (как test_contracts.py). */
import { beforeEach, describe, expect, it } from "vitest";
import {
  approve,
  can,
  ContractError,
  ContractsCtx,
  DEFAULTS,
  invalidateCache,
  payout,
  reject,
  scopeBindings,
  setContractSettings,
  submitReport,
  type Binding,
  type Category,
  type ContractsNotifier,
  type ContractsStore,
  type Option,
  type Payout,
  type Report,
} from "../src";

function binding(roleId: string, categoryId = 0, flags: Partial<Binding> = {}): Binding {
  return {
    id: Number(roleId),
    categoryId,
    roleId,
    mention: 1,
    canReview: 1,
    canPayout: 1,
    canCatalog: 0,
    canSettings: 0,
    updatedBy: null,
    createdAt: "",
    ...flags,
  };
}

function fakeStore() {
  const settings = new Map<string, unknown>();
  const reports = new Map<number, Report>();
  const payouts: Payout[] = [];
  const points = new Map<string, number>([["100", 50]]);
  const category: Category = {
    id: 1,
    name: "Рыбалка",
    emoji: null,
    position: 0,
    isActive: 1,
    reportChannelId: null,
    createdAt: "",
  };
  const option: Option = {
    id: 1,
    categoryId: 1,
    name: "Карп",
    price: 1000,
    emoji: null,
    position: 0,
    isActive: 1,
    pricing: "PER_UNIT",
    unit: "кг",
    allowFractional: 1,
    altUnitLabel: null,
    altUnitFactor: null,
    minQuantity: null,
    maxQuantity: null,
    createdAt: "",
  };
  let bindings: Binding[] = [binding("10")];
  const store = {
    getSetting: async (key: string) => settings.get(key) ?? null,
    setSetting: async (key: string, value: unknown) => void settings.set(key, value),
    getCategory: async () => category,
    getOption: async () => option,
    listBindings: async () => bindings,
    addReport: async (values: Partial<Report>) => {
      const id = reports.size + 1;
      reports.set(id, {
        ...values,
        id,
        status: "PENDING",
        paid: 0,
        imageKey: null,
        messageId: null,
      } as Report);
      return id;
    },
    getReport: async (id: number) => reports.get(id) ?? null,
    deleteReport: async (id: number) => void reports.delete(id),
    setReportMessage: async (id: number, channelId: string, messageId: string) => {
      Object.assign(reports.get(id)!, { channelId, messageId });
    },
    reviewReport: async (id: number, status: string, reviewerId: string, reason: string | null) => {
      const report = reports.get(id);
      if (!report || report.status !== "PENDING") return false;
      Object.assign(report, { status, reviewedBy: reviewerId, rejectReason: reason });
      return true;
    },
    claimPayout: async (
      _actor: string,
      includeRejected: boolean,
      build: (rows: Report[]) => Partial<Payout>,
    ) => {
      const rows = [...reports.values()].filter(
        (r) => !r.paid && (r.status === "APPROVED" || (includeRejected && r.status === "REJECTED")),
      );
      if (rows.length === 0) return [null, [], []];
      for (const r of rows) r.paid = 1;
      const approved = rows.filter((r) => r.status === "APPROVED");
      const record = { id: payouts.length + 1, ...build(approved) } as Payout;
      payouts.push(record);
      return [record, approved, rows.filter((r) => r.status === "REJECTED")];
    },
    getNotifyPref: async () => null,
    getUser: async (id: string) => (points.has(id) ? {} : null),
    changePoints: async (id: string, _author: string, delta: number) => {
      const old = points.get(id)!;
      points.set(id, old + delta);
      return [old, old + delta] as [number, number];
    },
  };
  return {
    store: store as unknown as ContractsStore,
    settings,
    reports,
    points,
    setBindings: (b: Binding[]) => void (bindings = b),
  };
}

const notifier: ContractsNotifier = {
  postReport: async (report) => [report.channelId!, "555", null, null],
  markReviewed: async () => undefined,
  closeReports: async () => undefined,
  dm: async () => undefined,
  postPanel: async () => "1",
  editPanel: async () => true,
};
const logs: string[] = [];
const audit = { log: async (_c: string, action: string) => void logs.push(action) };

const member = { id: "100", roleIds: new Set<string>() };
const reviewer = { id: "200", roleIds: new Set(["10"]) };
const admin = { id: "300", roleIds: new Set<string>(), isAdmin: true, canManageGuild: true };

let fake: ReturnType<typeof fakeStore>;
let ctx: ContractsCtx;
beforeEach(() => {
  invalidateCache();
  logs.length = 0;
  fake = fakeStore();
  fake.settings.set("contracts", { report_channel_id: "777" });
  ctx = new ContractsCtx(fake.store, audit, notifier);
});

describe("права", () => {
  it("свои привязки категории важнее общих", () => {
    const all = [binding("10"), binding("20", 5)];
    expect(scopeBindings(all, 5).map((b) => b.roleId)).toEqual(["20"]);
    expect(scopeBindings(all, 6).map((b) => b.roleId)).toEqual(["10"]);
  });

  it("администратор — все права, если включено; настройки — владельцу и «Управлять сервером»", () => {
    expect(can(admin, "review", [], DEFAULTS)).toBe(true);
    expect(can(admin, "review", [], { ...DEFAULTS, admin_full_access: false })).toBe(false);
    expect(can({ ...member, canManageGuild: true }, "settings", [], DEFAULTS)).toBe(true);
    expect(can(reviewer, "catalog", [binding("10")], DEFAULTS)).toBe(false);
  });
});

describe("подача и рассмотрение", () => {
  it("отчёт считается по цене за единицу, одобрение начисляет баллы один раз", async () => {
    fake.settings.set("punishments", { contract_points: 5 });
    const report = await submitReport(ctx, member, 1, {
      staticRaw: " 132056 ",
      quantityRaw: "2,5",
      linkRaw: "https://x/y.png",
    });
    expect(report).toMatchObject({
      staticId: "132056",
      quantity: 2.5,
      totalAmount: 2500,
      channelId: "777",
      messageId: "555",
    });
    await approve(ctx, reviewer, report.id);
    expect(fake.points.get("100")).toBe(55);
    await expect(approve(ctx, reviewer, report.id)).rejects.toMatchObject({ code: "ALREADY_REVIEWED" });
    expect(logs).toEqual(["contract_submit", "points_added", "contract_approve"]); // баллы — до записи об одобрении, как в _review
  });

  it("свой отчёт рассматривать нельзя, без скриншота — нельзя подать", async () => {
    await expect(submitReport(ctx, member, 1, { staticRaw: "1", quantityRaw: "1" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
      message: "Нужен скриншот: прикрепи файл или вставь ссылку.",
    });
    const report = await submitReport(ctx, reviewer, 1, {
      staticRaw: "1",
      quantityRaw: "1",
      linkRaw: "https://x/y.png",
    });
    await expect(approve(ctx, reviewer, report.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Нельзя рассматривать свой отчёт.",
    });
  });

  it("отказ требует причину и проверяет её длину", async () => {
    const report = await submitReport(ctx, member, 1, {
      staticRaw: "1",
      quantityRaw: "1",
      linkRaw: "https://x/y.png",
    });
    await expect(reject(ctx, reviewer, report.id, "  ")).rejects.toThrow("Укажи причину отказа.");
    const rejected = await reject(ctx, reviewer, report.id, " Нет скрина ");
    expect(rejected.rejectReason).toBe("Нет скрина");
  });
});

describe("выплата и настройки", () => {
  it("нечего выплачивать — null; одобренные сворачиваются в файл", async () => {
    expect(await payout(ctx, reviewer)).toBeNull();
    const report = await submitReport(ctx, member, 1, {
      staticRaw: "111",
      quantityRaw: "3",
      linkRaw: "https://x/y.png",
    });
    await approve(ctx, reviewer, report.id);
    const result = (await payout(ctx, reviewer, new Date("2026-12-02T10:05:00+03:00")))!;
    expect(result.file.name).toBe("02.12.26-10.05.txt");
    expect(result.file.content).toBe("staticId;amount;comment\n111;3000;Рыбалка\n");
    expect(logs.at(-1)).toBe("contract_payout");
  });

  it("настройки: ошибки собираются, без изменений не сохраняется", async () => {
    await expect(setContractSettings(ctx, admin, { top_size: "99", nope: 1 })).rejects.toThrow(
      new ContractError("INVALID_INPUT", "Размер топа: от 1 до 25\nНеизвестная настройка: nope"),
    );
    logs.length = 0;
    await setContractSettings(ctx, admin, { report_channel_id: "777" });
    expect(logs).toEqual([]);
    const next = await setContractSettings(ctx, admin, { top_size: "7" });
    expect(next.top_size).toBe(7);
    expect(logs).toEqual(["contract_settings_edit"]);
  });
});
