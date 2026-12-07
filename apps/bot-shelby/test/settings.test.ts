/** /настройки: у каждого раздела меню есть сборка, список команд для «Доступа к командам». */
import { describe, expect, it } from "vitest";
import type { BotContext, SlashCommand } from "../src/framework/types";
import { commandNames } from "../src/modules/settings/sections/admin";
import { SECTION_BUILDERS } from "../src/modules/settings/sections";
import { searchSections } from "../src/modules/settings/search";
import { SECTION_GROUPS, SECTIONS, type SettingsPanel } from "../src/modules/settings/panel";

describe("/настройки", () => {
  it("все разделы собираются: 22 из старого бота и «Повышение»", () => {
    expect(Object.keys(SECTION_BUILDERS).sort()).toEqual(Object.keys(SECTIONS).sort());
    expect(Object.keys(SECTIONS)).toHaveLength(23);
  });

  it("поиск раздела: по названию и описанию, без учёта регистра, ё и окончания", () => {
    const sections = SECTION_GROUPS.flatMap(([, keys]) =>
      keys.map((key): [string, string, string] => [key, ...SECTIONS[key]!]),
    );
    const find = (query: string) => searchSections(query, sections);
    // Список: все разделы, «Поиск» и «Обзор» — не больше 25 пунктов Discord.
    expect(sections.length + 2).toBeLessThanOrEqual(25);
    expect(find("ЧЕРНЫЙ")).toEqual(["blacklist"]);
    expect(find("выговор")).toEqual(["punish"]);
    expect(find("каналы")).toEqual(["main"]); // точное название
    expect(find("роль")[0]).toBe("family"); // сначала название
    expect(find("роль")).toContain("staff");
    expect(find("форум задач")).toEqual(["tasks"]);
    expect(find("абракадабра")).toEqual([]);
    expect(find(" !? ")).toEqual([]);
  });

  it("команды для доступа: подкоманды полным именем, без команд владельца, по алфавиту", () => {
    const commands = [
      {
        name: "чс",
        description: "ЧС",
        subcommands: [
          { name: "занести", description: "Занести" },
          { name: "вынести", description: "Вынести" },
        ],
      },
      { name: "бэкап", description: "Бэкап" },
      { name: "настройки", description: "Панель" },
      { name: "баллы", description: "Баллы" },
      { name: "Б", description: "заглавная" },
    ] as unknown as SlashCommand[];
    const panel = { ctx: { commands: () => commands } as unknown as BotContext } as SettingsPanel;
    expect(commandNames(panel)).toEqual([
      ["Б", "заглавная"],
      ["баллы", "Баллы"],
      ["чс вынести", "Вынести"],
      ["чс занести", "Занести"],
    ]);
  });
});
