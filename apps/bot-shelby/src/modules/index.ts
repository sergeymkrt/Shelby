/**
 * Модули бота в порядке COGS из bot.py старого бота (от порядка зависит очередь слушателей событий).
 * Перенесённые модули добавляются на своё место (PLAN.md, шаг 5; что повторить — docs/bot-parity.md).
 *
 * Порядок старого бота: core, settings, rules, verification, profiles, nicknames, points, moderation,
 * audit, autoroles, news, tempvoice, contracts, blacklist, suggestions, changerequests, reactionroles,
 * games, tasks, birthdays, bphelp, departures, backup, messagelog, wordfilter, say, roster, casefiles.
 */
import type { Module } from "../framework/types";
import { coreModule } from "./core";
import { newsModule } from "./news";
import { rulesModule } from "./rules";
import { sayModule } from "./say";

export const MODULES: Module[] = [coreModule, rulesModule, newsModule, sayModule];
