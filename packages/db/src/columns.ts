import { customType } from "drizzle-orm/mysql-core";

/**
 * Discord ID (snowflake): BIGINT в базе, строка в TypeScript.
 * В number 64-битный ID теряет точность, а bigint неудобен в JSON и в discord.js (там ID — строки).
 * Драйвер возвращает BIGINT строкой благодаря `supportBigNumbers` + `bigNumberStrings` (client.ts).
 */
export const discordId = customType<{ data: string; driverData: string | number | bigint }>({
  dataType: () => "bigint",
  toDriver: (value) => value,
  fromDriver: (value) => String(value),
});
