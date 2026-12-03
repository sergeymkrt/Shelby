/**
 * Применяет миграции Drizzle (drizzle/) к базе из DATABASE_URL. На Railway — pre-deploy сервиса бота.
 *
 *   DATABASE_URL=mysql://… pnpm bot:migrate   (локально с packages/db/.env — pnpm bot:migrate:dev)
 *
 * На базе старого бота при первом запуске только помечает 0000_baseline применённой (src/migrations.ts).
 * DDL в MySQL не откатывается транзакцией: если миграция упала посередине, база останется наполовину
 * изменённой — перед рискованной миграцией сделать бэкап.
 */
import { createDatabase } from "../src/client";
import { applyMigrations, schemaRevision } from "../src/migrations";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Задай DATABASE_URL");

const database = createDatabase(url);
try {
  await database.waitReady({
    onRetry: (attempt, attempts) => console.log(`База недоступна (попытка ${attempt} из ${attempts})`),
  });
  console.log(`База: ${database.label}, ${await database.serverLabel()}`);
  const applied = await applyMigrations(database);
  if (applied.length === 0) console.log("Новых миграций нет.");
  console.log(`Схема: ${await schemaRevision(database.db)}`);
} finally {
  await database.close();
}
