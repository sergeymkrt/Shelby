/**
 * Восстановление базы из снимка бэкапа (src/shared/backup.ts) в базу из DATABASE_URL.
 *
 *   pnpm bot:restore <откуда> [--replace]          переменные из окружения
 *   pnpm bot:restore:dev <откуда> [--replace]      + apps/bot-shelby/.env
 *
 * <откуда>: файл .db или .db.gz; ключ в бакете (backups/shelby-….db.gz) или latest — последняя копия
 * (нужны переменные бакета, как у бота).
 *
 * Порядок: применяет миграции (пустую базу создаёт целиком), затем переносит строки одной транзакцией.
 * Если в базе уже есть данные, без --replace ничего не делает; с --replace заменяет все таблицы снимком.
 * Перед --replace на боевой базе сделай свежий бэкап или дамп.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { Storage } from "@shelby/core/storage";
import { applyMigrations, createDatabase, LATEST_MIGRATION, schemaRevision } from "@shelby/db";
import { listBackups, readSnapshotInfo, restore } from "../src/shared/backup";

const args = process.argv.slice(2);
const replace = args.includes("--replace");
const from = args.find((a) => !a.startsWith("--"));
if (!from) {
  console.log("Использование: pnpm bot:restore <файл.db[.gz] | backups/….db.gz | latest> [--replace]");
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Задай DATABASE_URL базы, в которую восстанавливать");

async function load(source: string): Promise<{ data: Buffer; label: string }> {
  if (source === "latest" || source.startsWith("backups/")) {
    const storage = Storage.fromEnv(process.env);
    if (!storage)
      throw new Error("Бакет не настроен: задай ENDPOINT, BUCKET, ACCESS_KEY_ID, SECRET_ACCESS_KEY");
    let key = source;
    if (source === "latest") {
      const last = (await listBackups(storage)).at(-1);
      if (!last) throw new Error("В бакете нет копий");
      key = last.key;
    }
    const response = await fetch(await storage.url(key, 600));
    if (!response.ok) throw new Error(`Не удалось скачать ${key}: HTTP ${response.status}`);
    return { data: Buffer.from(await response.arrayBuffer()), label: `${storage.label}/${key}` };
  }
  // pnpm запускает скрипт из apps/bot-shelby: относительный путь считаем от папки, где набрана команда.
  const path = resolve(process.env.INIT_CWD ?? process.cwd(), source);
  return { data: readFileSync(path), label: path };
}

const dir = mkdtempSync(join(tmpdir(), "shelby-restore-"));
const database = createDatabase(url);
try {
  const { data, label } = await load(from);
  const file = join(dir, "snapshot.db");
  // gzip начинается с 1f 8b.
  writeFileSync(file, data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data);

  const info = readSnapshotInfo(file);
  const total = [...info.rows.values()].reduce((a, b) => a + b, 0);
  console.log(`Снимок: ${label}`);
  console.log(
    `  формат ${info.format}, схема ${info.schema ?? "?"}${info.createdAt ? `, создан ${info.createdAt}` : ""}, ` +
      `${info.rows.size} таблиц, ${total} строк`,
  );
  if (info.format > 2) throw new Error(`Формат снимка ${info.format} новее, чем понимает этот код`);
  if (info.format === 2 && info.schema !== LATEST_MIGRATION) {
    console.log(
      `  схема снимка ${info.schema}, код — ${LATEST_MIGRATION}: колонки переносятся по совпадающим именам`,
    );
  }

  await database.waitReady({ attempts: 3 });
  console.log(`База: ${database.label}, ${await database.serverLabel()}`);
  await applyMigrations(database);
  console.log(`Схема базы: ${await schemaRevision(database.db)}`);

  const result = await restore(database.pool, file, { replace });
  for (const [table, count] of result.restored) if (count > 0) console.log(`  ${table}: ${count}`);
  if (result.skippedTables.length > 0) {
    console.log(`Не перенесены (нет в schema.ts) таблицы: ${result.skippedTables.join(", ")}`);
  }
  if (result.skippedColumns.length > 0) {
    console.log(`Не перенесены (нет в schema.ts) колонки: ${result.skippedColumns.join(", ")}`);
  }
  const restored = [...result.restored.values()].reduce((a, b) => a + b, 0);
  console.log(`Готово: перенесено ${restored} строк${replace ? " (данные базы заменены)" : ""}.`);
} finally {
  await database.close();
  rmSync(dir, { recursive: true, force: true });
}
