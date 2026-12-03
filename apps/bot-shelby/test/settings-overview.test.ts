/** Обзор /настройки: статусы по настройкам и быстрые кнопки. */
import { describe, expect, it } from "vitest";
import { overviewEmbed, overviewStatus } from "../src/modules/settings/sections/overview";
import { SECTION_GROUPS, SECTIONS } from "../src/modules/settings/panel";

const store = (values: Record<string, unknown>) => ({
  getSetting: async (key: string, fallback?: unknown) => (key in values ? values[key] : fallback),
});
const guild = (roles: string[], channels: string[]) =>
  ({
    roles: { cache: new Map(roles.map((r) => [r, {}])) },
    channels: { cache: new Map(channels.map((c) => [c, {}])) },
  }) as never;

describe("обзор /настройки", () => {
  it("пустой сервер: обязательное — ⚠️, модули выключены", async () => {
    const overview = await overviewStatus(store({}), guild([], []));
    expect(overview.base.every((i) => i.status === "warn")).toBe(true);
    expect(overview.modules.every((i) => i.status === "off")).toBe(true);
    const { embed, quick } = overviewEmbed(overview);
    expect(embed.toJSON().description).toBe(
      "Настроено 0 из 6 обязательных. Начни с отмеченных ⚠️: кнопки ниже ведут сразу в нужный раздел.",
    );
    expect(quick.map((i) => i.section)).toEqual(["main", "family", "staff", "staff", "main"]);
  });

  it("удалённая роль и канал, частично настроенные модули", async () => {
    const overview = await overviewStatus(
      store({
        verify_channel_id: 10,
        family_role_id: "1488650733023789227",
        management_role_ids: [1],
        recruiter_role_ids: [2],
        management_alert_channel_id: 11,
        log_default_channel_id: 12,
        tasks_forum_id: 13,
        bp_help_forum_id: 14,
        roster_channel_id: 15,
        word_filter: { enabled: true, words: [] },
      }),
      guild(["1", "2"], ["10", "11", "13", "14", "15"]),
    );
    const view = Object.fromEntries(
      [...overview.base, ...overview.modules].map((i) => [i.label, [i.status, i.note]]),
    );
    expect(view["Семейная роль"]).toEqual(["warn", "роль удалена"]);
    expect(view["Логи (общий канал)"]).toEqual(["warn", "канал удалён"]);
    expect(view["Канал верификации"]).toEqual(["ok", undefined]);
    expect(view["Задачи"]).toEqual(["warn", "нет исполнителей"]);
    expect(view["Помощь с БП"]).toEqual(["warn", "панель не опубликована"]);
    expect(view["Состав"]).toEqual(["warn", "нет ролей рангов"]);
    expect(view["Фильтр слов"]).toEqual(["warn", "нет слов"]);
    expect(overviewEmbed(overview).embed.toJSON().fields![0]!.value).toContain("✅ Руководство");
  });

  it("в списке разделов каждый раздел ровно один раз", () => {
    const keys = SECTION_GROUPS.flatMap(([, list]) => list);
    expect(keys.sort()).toEqual(
      Object.keys(SECTIONS)
        .filter((k) => k !== "overview")
        .sort(),
    );
  });
});
