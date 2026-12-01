/**
 * Модули бота в порядке COGS из bot.py старого бота. Новые модули добавляются сюда по мере переноса
 * (PLAN.md, шаг 5; что повторить — docs/bot-parity.md).
 */
import type { Module } from "../framework/types";
import { coreModule } from "./core";

export const MODULES: Module[] = [coreModule];
