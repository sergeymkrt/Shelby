/** Модуль settings: /настройки — единая панель управления ботом (cogs/settings.py). */
import { BOT_NAME } from "@shelby/core";
import { isManagement, requires } from "@shelby/discord";
import type { Module } from "../framework/types";
import { openSettings } from "./settings/panel";

export const settingsModule: Module = {
  name: "settings",
  commands: [
    {
      name: "настройки",
      description: `Панель управления ботом ${BOT_NAME}`,
      checks: [requires(isManagement, "Настройки доступны только руководству.")],
      run: openSettings,
    },
  ],
};
