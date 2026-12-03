// Схема Drizzle и клиент MySQL. Схема повторяет базу старого бота один в один (см. schema.ts).
export * from "./schema";
export * as schema from "./schema";
export { discordId } from "./columns";
export { createDatabase, type Database, type Db, type WaitReadyOptions } from "./client";
export { nowIso, upsertSet } from "./helpers";
export { parseDatabaseUrl, redactDatabaseUrl } from "./url";
export * from "./repos/settings";
export * from "./repos/logs";
export * from "./repos/maintenance";

/**
 * Миграция Alembic старого бота, под которую написана schema.ts. Бот при старте сверяет её с alembic_version
 * и предупреждает, если старый бот успел поменять схему.
 */
export const EXPECTED_ALEMBIC_REVISION = "0013_transport";
export * from "./repos/nicknames";
export * from "./repos/users";
export * from "./repos/points";
export * from "./repos/warnings";
export * from "./repos/blacklist";
export * from "./repos/suggestions";
export * from "./repos/reactionroles";
export * from "./repos/tempvoice";
export * from "./repos/games";
export * from "./repos/tasks";
export * from "./repos/bphelp";
export * from "./repos/transport";
export * from "./repos/changerequests";
export * from "./repos/applications";
export * from "./sqlite-schema";
export * from "./repos/contracts";
