import type { PoolOptions } from "mysql2";

/**
 * Разбирает DATABASE_URL в настройки mysql2. Принимает те же адреса, что старый бот:
 * `mysql://` и `mariadb://` от Railway, а также SQLAlchemy-вид с драйвером (`mysql+aiomysql://`).
 * Кодировка по умолчанию utf8mb4 (кириллица и эмодзи), как в старом боте.
 * SQLite (путь к файлу в DB_PATH/DATABASE_URL) новый бот не поддерживает: на проде MySQL.
 */
export function parseDatabaseUrl(target: string): PoolOptions {
  if (!target.includes("://")) {
    throw new Error(
      `DATABASE_URL должен быть адресом MySQL (mysql://user:pass@host:3306/db), сейчас похоже на файл SQLite: ${target}`,
    );
  }
  const scheme = target.slice(0, target.indexOf("://"));
  const backend = scheme.split("+")[0]!.toLowerCase();
  if (backend !== "mysql" && backend !== "mariadb") {
    throw new Error(`Поддерживается только MySQL/MariaDB, в DATABASE_URL указано: ${scheme}`);
  }
  const url = new URL(`mysql://${target.slice(scheme.length + 3)}`);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: database || undefined,
    charset: (url.searchParams.get("charset") ?? "utf8mb4").toUpperCase(),
  };
}

/** Адрес для логов без пароля: `mysql://bot:***@host:3306/db`. */
export function redactDatabaseUrl(options: PoolOptions): string {
  const auth = options.user ? `${options.user}${options.password ? ":***" : ""}@` : "";
  return `mysql://${auth}${options.host}:${options.port}/${options.database ?? ""}`;
}
