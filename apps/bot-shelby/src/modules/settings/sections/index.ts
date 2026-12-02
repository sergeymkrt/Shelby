/** Разделы /настройки: ключ раздела → сборка эмбеда и компонентов. */
import type { EmbedBuilder } from "discord.js";
import type { SettingsPanel } from "../panel";
import {
  buildAccess,
  buildFactions,
  buildLogs,
  buildNews,
  buildPunish,
  buildRules,
  buildTempvoice,
  buildWordfilter,
} from "./admin";
import { buildAutoroles, buildFamily, buildMain, buildOverview, buildStaff } from "./basic";
import {
  buildBirthdays,
  buildBlacklist,
  buildBphelp,
  buildCasepanel,
  buildChanges,
  buildRoster,
  buildSuggestions,
  buildTasks,
} from "./features";

export const SECTION_BUILDERS: Record<string, (panel: SettingsPanel) => Promise<EmbedBuilder>> = {
  overview: buildOverview,
  main: buildMain,
  family: buildFamily,
  staff: buildStaff,
  autoroles: buildAutoroles,
  blacklist: buildBlacklist,
  suggestions: buildSuggestions,
  changes: buildChanges,
  roster: buildRoster,
  casepanel: buildCasepanel,
  tasks: buildTasks,
  bphelp: buildBphelp,
  birthdays: buildBirthdays,
  factions: buildFactions,
  news: buildNews,
  tempvoice: buildTempvoice,
  punish: buildPunish,
  wordfilter: buildWordfilter,
  access: buildAccess,
  logs: buildLogs,
  rules: buildRules,
};
