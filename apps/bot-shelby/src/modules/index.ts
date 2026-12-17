/**
 * Модули бота в порядке COGS из bot.py старого бота (от порядка зависит очередь слушателей событий).
 * Что делает каждый модуль — docs/bot-modules.md.
 *
 * Порядок старого бота: core, settings, rules, verification, profiles, nicknames, points, moderation,
 * audit, autoroles, news, tempvoice, contracts, blacklist, suggestions, changerequests, reactionroles,
 * games, tasks, bphelp, transport, birthdays, departures, backup, messagelog, wordfilter, say, roster, casefiles.
 */
import type { Module } from "../framework/types";
import { auditModule } from "./audit";
import { automodModule } from "./automod";
import { blackjackModule } from "./blackjack";
import { remindersModule } from "./reminders";
import { autorolesModule } from "./autoroles";
import { backupModule } from "./backup";
import { birthdaysModule } from "./birthdays";
import { blacklistModule } from "./blacklist";
import { bphelpModule } from "./bphelp";
import { casefilesModule } from "./casefiles";
import { changerequestsModule } from "./changerequests";
import { coreModule } from "./core";
import { contractsModule } from "./contracts";
import { departuresModule } from "./departures";
import { gamesModule } from "./games";
import { messagelogModule } from "./messagelog";
import { moderationModule } from "./moderation";
import { newsModule } from "./news";
import { panelsModule } from "./panels";
import { pointsModule } from "./points";
import { profilesModule } from "./profiles";
import { promotionsModule } from "./promotions";
import { nicknamesModule } from "./nicknames";
import { reactionrolesModule } from "./reactionroles";
import { rosterModule } from "./roster";
import { rulesModule } from "./rules";
import { sayModule } from "./say";
import { settingsModule } from "./settings";
import { siteModule } from "./site";
import { suggestionsModule } from "./suggestions";
import { tasksModule } from "./tasks";
import { tempvoiceModule } from "./tempvoice";
import { transportModule } from "./transport";
import { verificationModule } from "./verification";
import { wordfilterModule } from "./wordfilter";

export const MODULES: Module[] = [
  coreModule,
  settingsModule,
  rulesModule,
  verificationModule,
  profilesModule,
  nicknamesModule,
  pointsModule,
  moderationModule,
  auditModule,
  autorolesModule,
  newsModule,
  tempvoiceModule,
  contractsModule,
  blacklistModule,
  suggestionsModule,
  changerequestsModule,
  reactionrolesModule,
  gamesModule,
  tasksModule,
  bphelpModule,
  transportModule,
  birthdaysModule,
  departuresModule,
  backupModule,
  messagelogModule,
  wordfilterModule,
  automodModule,
  sayModule,
  rosterModule,
  casefilesModule,
  // Новые модули (после перехода со старого бота).
  panelsModule,
  promotionsModule,
  remindersModule,
  blackjackModule,
  siteModule,
];
