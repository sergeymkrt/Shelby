import { defineConfig } from "drizzle-kit";

/**
 * Миграции схемы — drizzle/ (в git). Схему меняем так:
 *   1. правим src/schema.ts;
 *   2. `pnpm --filter @shelby/db db:generate --name <что_меняем>` — новый файл в drizzle/, проверить SQL глазами;
 *   3. на Railway миграции применяет pre-deploy (`pnpm bot:migrate`), локально — `pnpm --filter @shelby/db migrate`.
 * `drizzle-kit push` не используем: он меняет базу без файла миграции.
 *
 * 0000_baseline — схема на момент перехода со старого бота (Alembic 0013_transport). На базе старого бота
 * она не выполняется, а только помечается применённой (scripts/migrate.ts).
 */
// Старый бот принимал SQLAlchemy-адрес `mysql+aiomysql://…`: убираем драйвер.
const url = (process.env.DATABASE_URL ?? "").replace(/^(mysql|mariadb)\+\w+:\/\//, "mysql://");

export default defineConfig({
  dialect: "mysql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
  // Таблица Alembic осталась от старого бота: не трогаем и не сравниваем.
  tablesFilter: ["!alembic_version"],
});
