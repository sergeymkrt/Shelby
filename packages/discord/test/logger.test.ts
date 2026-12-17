/** Logger: как tests/test_logger.py старого бота (вложения в лог-канале) и правила выбора канала и полей. */
import type { LogRow } from "@shelby/db";
import { DiscordAPIError, type APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import { cut, Logger, type LogStore } from "../src/logger";

class FakeStore implements LogStore {
  rows: LogRow[] = [];
  constructor(private readonly settings: Record<string, unknown>) {}
  async addLog(row: LogRow) {
    this.rows.push(row);
  }
  async getSetting(key: string, defaultValue?: unknown) {
    return key in this.settings ? this.settings[key] : defaultValue;
  }
}

interface SentMessage {
  embeds: { toJSON(): APIEmbed }[];
  files?: { name?: string; attachment: Buffer }[];
}

class FakeChannel {
  id = "10";
  name = "логи";
  sent: SentMessage[] = [];
  constructor(private readonly forbidFiles = false) {}
  isSendable() {
    return true;
  }
  async send(message: SentMessage) {
    if (this.forbidFiles && message.files?.length) {
      throw new DiscordAPIError(
        { code: 50013, message: "Missing Permissions" },
        50013,
        403,
        "POST",
        "/x",
        {},
      );
    }
    this.sent.push(message);
  }
}

function make(
  channel: FakeChannel | null,
  settings: Record<string, unknown> = { log_contracts_channel_id: 10 },
) {
  const store = new FakeStore(settings);
  const client = {
    channels: { cache: new Map(channel ? [["10", channel]] : []), fetch: async () => null },
  };
  return { logger: new Logger(store, client as never), store };
}

describe("Logger: вложения (test_logger.py)", () => {
  it("файл прикладывается к сообщению в лог-канале, в базу не пишется", async () => {
    const channel = new FakeChannel();
    const { logger, store } = make(channel);
    await logger.log("contracts", "contract_payout", {
      message: "Выплата #1",
      files: [["15.11.26.txt", "a;1;Грузы\n"]],
    });
    const [sent] = channel.sent;
    const [file] = sent!.files!;
    expect(file!.name).toBe("15.11.26.txt");
    expect(file!.attachment.toString("utf8")).toBe("a;1;Грузы\n");
    expect(store.rows[0]!.action).toBe("contract_payout");
  });

  it("нет права прикреплять файлы — запись всё равно уходит", async () => {
    const channel = new FakeChannel(true);
    const { logger } = make(channel);
    await logger.log("contracts", "contract_payout", { message: "Выплата #1", files: [["p.txt", "x"]] });
    const [sent] = channel.sent;
    expect(sent!.files).toBeUndefined();
    const fields = sent!.embeds[0]!.toJSON().fields!;
    expect(fields.at(-1)!.value).toContain("не приложено");
  });

  it("без файлов — пустой список вложений", async () => {
    const channel = new FakeChannel();
    const { logger } = make(channel);
    await logger.log("contracts", "contract_submit", { message: "Отчёт #1" });
    expect(channel.sent[0]!.files).toEqual([]);
  });
});

describe("Logger: запись и эмбед", () => {
  it("запись в базу: поля после текста, metadata в формате Python, ID строками", async () => {
    const { logger, store } = make(null, {});
    await logger.log("points", "points_added", {
      user: "1488650733023789227",
      actor: "798548965258952765",
      message: "Начислено 5",
      metadata: { было: 10, роли: ["1488650733023789227"] },
      fields: [
        ["Причина", "за контракт"],
        ["Пусто", ""],
      ],
    });
    expect(store.rows[0]).toEqual({
      category: "points",
      action: "points_added",
      userId: "1488650733023789227",
      actorId: "798548965258952765",
      targetId: null,
      message: "Начислено 5\nПричина: за контракт",
      metadata: '{"было": 10, "роли": [1488650733023789227]}',
      jumpLink: null,
    });
  });

  it("неизвестная категория уходит в errors с исходной категорией", async () => {
    const { logger, store } = make(null, {});
    await logger.log("нет-такой", "x");
    expect(store.rows[0]!.category).toBe("errors");
    expect(store.rows[0]!.metadata).toBe('{"исходная_категория": "нет-такой"}');
  });

  it("общий канал — запасной, кроме шумных категорий", async () => {
    const channel = new FakeChannel();
    const { logger } = make(channel, { log_default_channel_id: "10" });
    await logger.log("points", "points_added");
    await logger.log("messages", "message_deleted");
    expect(channel.sent).toHaveLength(1);
  });

  it("эмбед: заголовок, подписи людей по категории, цель не дублируется, подробности", async () => {
    const channel = new FakeChannel();
    const { logger } = make(channel, { log_default_channel_id: 10 });
    await logger.log("warnings", "warning_issued", {
      user: "1488650733023789227",
      actor: "798548965258952765",
      target: "1488650733023789227",
      message: "Причина",
      metadata: { срок: "3 д", список: ["a", 1] },
      jumpLink: "https://discord.com/channels/1/2/3",
    });
    const embed = channel.sent[0]!.embeds[0]!.toJSON();
    expect(embed.title).toBe("Выговоры · Выдан выговор");
    expect(embed.description).toBe("Причина");
    expect(embed.footer!.text).toBe("Shelby · warnings/warning_issued");
    expect(embed.fields!.map((f) => [f.name, f.value])).toEqual([
      ["Участник", "<@1488650733023789227> (`1488650733023789227`)"],
      ["Выдал", "<@798548965258952765> (`798548965258952765`)"],
      ["Подробности", "**срок:** 3 д\n**список:** ['a', 1]"],
      ["Ссылка", "[Перейти](https://discord.com/channels/1/2/3)"],
    ]);
  });

  it("logException: текст, тип ошибки и трейсбек", async () => {
    const channel = new FakeChannel();
    const { logger, store } = make(channel, { log_errors_channel_id: 10 });
    await logger.logException("view_error", new TypeError("сломалось"), { message: "Панель дел: case:open" });
    expect(store.rows[0]!.message).toBe("Панель дел: case:open\nTypeError: сломалось");
    const fields = channel.sent[0]!.embeds[0]!.toJSON().fields!;
    expect(fields.at(-1)!.name).toBe("Трейсбек");
  });

  it("cut режет по символам Unicode и ставит многоточие", () => {
    expect(cut("абвгд", 5)).toBe("абвгд");
    expect(cut("абвгде", 5)).toBe("абвг…");
    expect(cut("🙂🙂🙂", 2)).toBe("🙂…");
  });
});

describe("Logger: выключенные на панели категории и события", () => {
  it("в канал не уходит, в базу пишется", async () => {
    const channel = new FakeChannel();
    const { logger, store } = make(channel, {
      log_contracts_channel_id: 10,
      log_disabled: { contracts: ["contract_submit"] },
    });
    await logger.log("contracts", "contract_submit", { message: "Отчёт" });
    await logger.log("contracts", "contract_approve", { message: "Одобрен" });
    expect(store.rows.map((r) => r.action)).toEqual(["contract_submit", "contract_approve"]);
    expect(channel.sent).toHaveLength(1);
  });
  it("категория целиком", async () => {
    const channel = new FakeChannel();
    const { logger } = make(channel, { log_contracts_channel_id: 10, log_disabled: { contracts: ["*"] } });
    await logger.log("contracts", "contract_approve", { message: "Одобрен" });
    expect(channel.sent).toHaveLength(0);
  });
});
