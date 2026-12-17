/** Вкладка «Панели Discord»: задания боту и пример сообщения. */
import { describe, expect, it } from "vitest";
import {
  BOT_PANELS,
  BOT_TABS,
  CHANNEL_ANNOUNCEMENT,
  CHANNEL_FORUM,
  CHANNEL_TEXT,
  checkPanelPublish,
  panelPreviewOf,
  parsePanelJob,
} from "../src/site";

const CH = "910000000000000001";

describe("панели Discord", () => {
  it("ключи уникальны, ссылки на настройки ведут во вкладки панели", () => {
    expect(new Set(BOT_PANELS.map((p) => p.key)).size).toBe(BOT_PANELS.length);
    for (const p of BOT_PANELS) {
      if (p.settings) expect(BOT_TABS.some((t) => t.key === p.settings!.tab)).toBe(true);
      if (p.publish === "channel") expect(p.channelTypes?.length).toBeGreaterThan(0);
      if (p.publish === "bot") expect(p.command).toBeTruthy();
    }
  });

  it("разбор задания: неизвестное и чужие способы публикации отбрасываются", () => {
    expect(parsePanelJob({ op: "check" })).toEqual({ op: "check" });
    expect(parsePanelJob({ op: "refresh" })).toEqual({ op: "refresh", kind: null });
    expect(parsePanelJob({ op: "refresh", kind: "tasks" })).toEqual({ op: "refresh", kind: "tasks" });
    expect(parsePanelJob({ op: "refresh", kind: "нет" })).toBeNull();
    expect(parsePanelJob({ op: "publish", kind: "tasks", channelId: CH })).toEqual({
      op: "publish",
      kind: "tasks",
      channelId: CH,
    });
    expect(parsePanelJob({ op: "publish", kind: "bphelp", channelId: CH })?.op).toBe("publish");
    expect(parsePanelJob({ op: "publish", kind: "roster", channelId: CH })).toBeNull();
    expect(parsePanelJob({ op: "publish", kind: "tasks", channelId: 123 })).toBeNull();
    expect(parsePanelJob({ op: "drop" })).toBeNull();
    expect(parsePanelJob(null)).toBeNull();
  });

  it("публикация: тип канала проверяется по панели", () => {
    expect(checkPanelPublish("tasks", CHANNEL_FORUM)).toBeNull();
    expect(checkPanelPublish("rules", CHANNEL_ANNOUNCEMENT)).toBeNull();
    expect(checkPanelPublish("rules", CHANNEL_FORUM)).toMatch(/типа/);
    expect(checkPanelPublish("tasks", null)).toMatch(/не найден/);
    expect(checkPanelPublish("bphelp", CHANNEL_FORUM)).toBeNull();
    expect(checkPanelPublish("bphelp", CHANNEL_TEXT)).toMatch(/форум/);
    expect(checkPanelPublish("roster", CHANNEL_TEXT)).toMatch(/иначе/);
    expect(checkPanelPublish("нет", CHANNEL_TEXT)).toMatch(/Нет такой/);
  });

  it("пример: эмбеды и кнопки из JSON сообщения", () => {
    expect(
      panelPreviewOf({
        content: "",
        embeds: [{ title: "T", color: 255, fields: [{ name: "a", value: "b" }], footer: { text: "f" } }],
        components: [
          { type: 1, components: [{ type: 2, style: 3, label: "Go", emoji: { name: "📝" } }] },
          { type: 1, components: [] },
        ],
      }),
    ).toEqual({
      content: undefined,
      embeds: [
        {
          title: "T",
          description: undefined,
          color: 255,
          fields: [{ name: "a", value: "b" }],
          footer: "f",
          image: undefined,
        },
      ],
      rows: [[{ label: "Go", style: 3, emoji: "📝" }]],
    });
    expect(panelPreviewOf("мусор")).toEqual({ content: undefined, embeds: [], rows: [] });
  });
});
