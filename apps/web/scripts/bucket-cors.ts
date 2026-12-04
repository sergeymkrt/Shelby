/**
 * Разрешить сайту грузить файлы форм прямо в бакет (CORS). Один раз на бакет и при смене адреса сайта.
 *   pnpm --filter web bucket:cors https://адрес-сайта [ещё адрес…]
 * Переменные S3_* — из окружения (локально: pnpm --filter web bucket:cors:dev …, читает apps/web/.env).
 */
import { Storage } from "@shelby/core/storage";

const origins = process.argv.slice(2).map((o) => o.replace(/\/+$/, ""));
if (!origins.length || origins.some((o) => !/^https?:\/\/[^/\s]+$/.test(o))) {
  console.error(
    "Укажите адреса сайта: pnpm --filter web bucket:cors https://example.com http://localhost:3000",
  );
  process.exit(1);
}
const storage = Storage.fromEnv(process.env, (e) => console.error(e));
if (!storage) {
  console.error(
    "Хранилище не настроено: нужны S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY.",
  );
  process.exit(1);
}
await storage.allowBrowserUploads(origins);
console.log(`CORS бакета ${storage.label}: загрузка разрешена для ${origins.join(", ")}`);
