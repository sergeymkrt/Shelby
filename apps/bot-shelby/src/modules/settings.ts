/** Модуль settings: /настройки — единая панель управления ботом (cogs/settings.py). */
import { BOT_NAME } from "@shelby/core";
import { isManagement, requires } from "@shelby/discord";
import { opt } from "../framework/commands";
import type { Module } from "../framework/types";
import { autocompleteSection, openSettings } from "./settings/panel";

export const settingsModule: Module = {
  name: "settings",
  commands: [
    {
      name: "настройки",
      description: `Панель управления ботом ${BOT_NAME}`,
      checks: [requires(isManagement, "Настройки доступны только руководству.")],
      options: [opt.string("раздел", "Какой раздел открыть", { autocomplete: true })],
      autocomplete: { раздел: autocompleteSection },
      run: openSettings,
    },
  ],
};
