import { defineConfig } from "drizzle-kit";

/**
 * Только для сверки схемы: `pnpm --filter @shelby/db db:pull` читает тестовую базу и пишет
 * сгенерированную схему в drizzle/pull/ (в git не попадает).
 * `drizzle-kit push` и `migrate` до переключения на нового бота НЕ запускать (PLAN.md, шаг 2).
 */
// Старый бот принимает SQLAlchemy-адрес `mysql+aiomysql://…`: убираем драйвер.
const url = (process.env.DATABASE_URL ?? "").replace(/^(mysql|mariadb)\+\w+:\/\//, "mysql://");

export default defineConfig({
  dialect: "mysql",
  schema: "./src/schema.ts",
  out: "./drizzle/pull",
  dbCredentials: { url },
  // Таблица Alembic не наша: не трогаем и не сравниваем.
  tablesFilter: ["!alembic_version"],
});
