/**
 * Регистрация слэш-команд на сервере SERVER_ID, как синхронизация disnake (test_guilds=[SERVER_ID]):
 * набор guild-команд перезаписывается целиком. Сбой — лог «command_sync_error» с подсказкой, затем
 * сверка числа команд на сервере.
 */
import { createConsoleLog } from "@shelby/core";
import { Routes } from "discord.js";
import { commandPayload } from "./commands";
import type { BotContext } from "./types";

const log = createConsoleLog("shelby");

export async function syncCommands(ctx: BotContext): Promise<void> {
  const { client, config } = ctx;
  const applicationId = client.application?.id ?? client.user?.id;
  if (!applicationId) return;
  const body = ctx.commands().map(commandPayload);
  try {
    await client.rest.put(Routes.applicationGuildCommands(applicationId, config.serverId), { body });
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    log.error(`Синхронизация команд: ${text}`);
    await ctx.logger.log("errors", "command_sync_error", {
      message: `${text}\nПроверь SERVER_ID и scope applications.commands у приглашения бота.`,
    });
  }

  try {
    const registered = (await client.rest.get(
      Routes.applicationGuildCommands(applicationId, config.serverId),
    )) as unknown[];
    if (registered.length >= body.length)
      log.info(`Команды синхронизированы: ${registered.length} на сервере ${config.serverId}`);
    else log.warn(`На сервере ${config.serverId} ${registered.length} команд из ${body.length}`);
  } catch (error) {
    log.error(
      `Не удалось получить команды сервера ${config.serverId}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
