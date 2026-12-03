import { sql } from "drizzle-orm";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import type { RowDataPacket } from "mysql2";
import { createPool, type Pool } from "mysql2/promise";
import * as schema from "./schema";
import { parseDatabaseUrl, redactDatabaseUrl } from "./url";

export type Db = MySql2Database<typeof schema>;

export interface Database {
  db: Db;
  pool: Pool;
  /** Адрес без пароля, для логов. */
  label: string;
  /** Время простого запроса в секундах; заодно проверка, что база доступна. */
  ping(): Promise<number>;
  /** «MySQL 8.4.13», «MariaDB 11.4.2». */
  serverLabel(): Promise<string>;
  /** Ждёт, пока база начнёт принимать подключения (как wait_ready старого бота). */
  waitReady(options?: WaitReadyOptions): Promise<void>;
  close(): Promise<void>;
}

export interface WaitReadyOptions {
  attempts?: number;
  /** Пауза в мс, растёт с номером попытки до 15 с. */
  delayMs?: number;
  onRetry?: (attempt: number, attempts: number, error: unknown) => void;
}

export function createDatabase(databaseUrl: string): Database {
  const options = parseDatabaseUrl(databaseUrl);
  const pool = createPool({
    ...options,
    // BIGINT (Discord ID) приходит строкой без потери точности.
    supportBigNumbers: true,
    bigNumberStrings: true,
    // DATETIME в таблицах сайта и EMS — UTC. Старые таблицы бота семьи хранят время строками и это не трогает.
    timezone: "Z",
    connectionLimit: 10,
    // Аналог pool_pre_ping/pool_recycle: MySQL закрывает простаивающие соединения (wait_timeout),
    // поэтому простаивающие соединения закрываем сами раньше, а живые держим keep-alive.
    // Оборванное соединение mysql2 выбрасывает из пула сам.
    maxIdle: 2,
    idleTimeout: 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    connectTimeout: 10_000,
  });
  const db = drizzle(pool, { schema, mode: "default" });

  async function ping(): Promise<number> {
    const start = performance.now();
    await db.execute(sql`select 1`);
    return (performance.now() - start) / 1000;
  }

  return {
    db,
    pool,
    label: redactDatabaseUrl(options),
    ping,
    async serverLabel() {
      const [rows] = await pool.query<RowDataPacket[]>("select version() as version");
      const version = String(rows[0]?.version ?? "");
      const name = /mariadb/i.test(version) ? "MariaDB" : "MySQL";
      return `${name} ${version.split("-")[0]}`.trim();
    },
    async waitReady({ attempts = 20, delayMs = 3000, onRetry }: WaitReadyOptions = {}) {
      for (let attempt = 1; ; attempt++) {
        try {
          await ping();
          return;
        } catch (error) {
          if (attempt >= attempts) throw error;
          onRetry?.(attempt, attempts, error);
          await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs * attempt, 15_000)));
        }
      }
    },
    close: () => pool.end(),
  };
}
