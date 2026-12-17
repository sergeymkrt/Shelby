/** /панели-обновить: где лежат панели и как бот узнаёт их по кнопкам. */
import { Setting } from "@shelby/core";
import type { Message } from "discord.js";
import { describe, expect, it } from "vitest";
import {
  getPanelLocations,
  mergeLocations,
  parseLocations,
  rememberPanel,
  type PanelLocation,
} from "../src/shared/panelLocations";
import { BUTTON_PANELS, panelKindOf } from "../src/shared/panels";

const BIG = "1488650733023789227";
const BIG2 = "1488650733023789228";

function memorySettings() {
  const store = new Map<string, unknown>();
  return {
    store,
    settings: {
      getSetting: async (key: string, fallback?: unknown) => (store.has(key) ? store.get(key) : fallback),
      setSetting: async (key: string, value: unknown) => void store.set(key, value),
    },
  };
}

const message = (channelId: string, id: string) => ({ channelId, id }) as Message;

describe("места панелей", () => {
  it("разбор: битые записи и неизвестные виды пропускаются, ID — строки", () => {
    expect(
      parseLocations([
        { kind: "tasks", channel_id: BIG, message_ids: [BIG2] },
        { kind: "unknown", channel_id: 1, message_ids: [2] },
        { kind: "rules", channel_id: BIG, message_ids: [] },
        "мусор",
      ]),
    ).toEqual([{ kind: "tasks", channelId: BIG, messageIds: [BIG2] }]);
    expect(parseLocations(null)).toEqual([]);
  });

  it("слияние: та же панель не дублируется, правила в канале заменяются", () => {
    const stored: PanelLocation[] = [
      { kind: "tasks", channelId: "1", messageIds: ["10"] },
      { kind: "rules", channelId: "2", messageIds: ["20", "21"] },
    ];
    expect(
      mergeLocations(stored, [
        { kind: "tasks", channelId: "1", messageIds: ["10"] },
        { kind: "tasks", channelId: "3", messageIds: ["30"] },
        { kind: "rules", channelId: "2", messageIds: ["22"] },
      ]),
    ).toEqual([
      { kind: "tasks", channelId: "1", messageIds: ["10"] },
      { kind: "tasks", channelId: "3", messageIds: ["30"] },
      { kind: "rules", channelId: "2", messageIds: ["22"] },
    ]);
  });

  it("запоминание при публикации: в настройках BigInt, обратно — строки", async () => {
    const { store, settings } = memorySettings();
    await rememberPanel({ settings } as never, "verification", message(BIG, BIG2));
    await rememberPanel({ settings } as never, "rules", [message("5", "50"), message("5", "51")]);
    expect(store.get(Setting.PANEL_MESSAGES)).toEqual([
      { kind: "verification", channel_id: BigInt(BIG), message_ids: [BigInt(BIG2)] },
      { kind: "rules", channel_id: 5n, message_ids: [50n, 51n] },
    ]);
    expect(await getPanelLocations({ settings } as never)).toEqual([
      { kind: "verification", channelId: BIG, messageIds: [BIG2] },
      { kind: "rules", channelId: "5", messageIds: ["50", "51"] },
    ]);
  });
});

describe("панель по кнопкам", () => {
  const withButtons = (...ids: string[]) =>
    ({ components: [{ components: ids.map((customId) => ({ customId })) }] }) as unknown as Message;

  it.each(Object.entries(BUTTON_PANELS))("%s — по своему custom_id", (kind, panel) => {
    expect(panelKindOf(withButtons(panel.customIds.at(-1)!))).toBe(kind);
  });

  it("каждая панель узнаётся по кнопкам из собственного payload", () => {
    for (const [kind, panel] of Object.entries(BUTTON_PANELS)) {
      const payload = panel.payload() as {
        components: { toJSON(): { components: { custom_id?: string }[] } }[];
      };
      const ids = payload.components.flatMap((row) => row.toJSON().components.map((c) => c.custom_id ?? ""));
      expect(panelKindOf(withButtons(...ids)), kind).toBe(kind);
    }
  });

  it("чужие кнопки и сообщения без кнопок — не панель", () => {
    expect(panelKindOf(withButtons("suggest:vote:1:up", "rr:1:2"))).toBeNull();
    expect(panelKindOf({ components: [] } as unknown as Message)).toBeNull();
  });
});

describe("реестр панелей для сайта", () => {
  it("все панели с кнопками есть во вкладке «Панели Discord», пример с кнопками", async () => {
    const { BOT_PANELS, panelPreviewOf } = await import("@shelby/core/site");
    for (const [kind, panel] of Object.entries(BUTTON_PANELS)) {
      expect(BOT_PANELS.some((p) => p.key === kind)).toBe(true);
      const preview = panelPreviewOf(JSON.parse(JSON.stringify(panel.payload())));
      expect(preview.embeds.length).toBeGreaterThan(0);
      expect(preview.rows.flat().length).toBeGreaterThan(0);
    }
  });
});
