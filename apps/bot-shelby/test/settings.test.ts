/** /настройки: у каждого раздела меню есть сборка, список команд для «Доступа к командам». */
import type { AutocompleteInteraction } from "discord.js";
import { describe, expect, it } from "vitest";
import type { BotContext, SlashCommand } from "../src/framework/types";
import { commandNames } from "../src/modules/settings/sections/admin";
import { SECTION_BUILDERS } from "../src/modules/settings/sections";
import {
  autocompleteSection,
  findSections,
  resolveSection,
  SECTION_GROUPS,
  SECTIONS,
  type SettingsPanel,
} from "../src/modules/settings/panel";

describe("/настройки", () => {
  it("все разделы собираются: 22 из старого бота и «Повышение»", () => {
    expect(Object.keys(SECTION_BUILDERS).sort()).toEqual(Object.keys(SECTIONS).sort());
    expect(Object.keys(SECTIONS)).toHaveLength(23);
  });

  it("поиск раздела: по названию и описанию, без учёта регистра, ё и окончания", () => {
    const all = SECTION_GROUPS.flatMap(([, keys]) => keys);
    expect(findSections("")).toEqual(all);
    expect(all.length).toBeLessThanOrEqual(25); // предел подсказок Discord
    expect(findSections("ЧЕРНЫЙ")).toEqual(["blacklist"]);
    expect(findSections("выг")).toEqual(["punish"]);
    expect(findSections("каналы").slice(0, 2)).toEqual(["main", "tempvoice"]); // сначала название
    expect(findSections("роль")).toContain("staff");
    expect(findSections("форум задач")).toEqual(["tasks"]);
    expect(findSections("абракадабра")).toEqual([]);
  });

  it("параметр «раздел»: ключ из подсказки, введённый текст, ничего не нашлось", () => {
    expect(resolveSection("logs")).toBe("logs");
    expect(resolveSection("Логи")).toBe("logs");
    expect(resolveSection("constructor")).toBeNull();
  });

  it("подсказки: название с описанием, значение — ключ", async () => {
    let choices: unknown;
    await autocompleteSection(
      {} as BotContext,
      {
        options: { getFocused: () => "выг" },
        respond: async (value: unknown) => void (choices = value),
      } as unknown as AutocompleteInteraction,
    );
    expect(choices).toEqual([{ name: `Наказания и баллы — ${SECTIONS.punish![1]}`, value: "punish" }]);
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
