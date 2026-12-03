# Деплой бота Shelby на Railway

Бот работает на Railway одним сервисом из этого репозитория. Сборка — Railpack (без Dockerfile). Все настройки сервиса задаются в интерфейсе Railway (config-as-code не используем).

## Скрипты

Из корня репозитория:

Прод-скрипты берут переменные только из окружения (на Railway — Variables) и `.env` не трогают. Для локальной работы у каждого есть вариант `:dev`, он дополнительно читает `.env` (`apps/bot-shelby/.env` для бота, `packages/db/.env` для базы); переменные окружения важнее `.env`.

| Скрипт                  | Локально                    | Что делает                                                                           |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm bot:build`        |                             | сборка бота и общих пакетов (`apps/bot-shelby/dist`)                                 |
| `pnpm bot:start`        | `pnpm bot:start:dev`        | запуск собранного бота                                                               |
| `pnpm bot:migrate`      | `pnpm bot:migrate:dev`      | применить новые миграции Drizzle (`packages/db/drizzle/`) к базе из `DATABASE_URL`   |
| `pnpm bot:check-schema` | `pnpm bot:check-schema:dev` | сверка схемы Drizzle с базой из `DATABASE_URL`, только чтение; код 1 при расхождении |
|                         | `pnpm bot:dev`              | бот из исходников с перезапуском при правках                                         |

## Настройки сервиса

Корень сервиса — корень репозитория (бот собирается вместе с `packages/*`), ветка `main`.

| Где (Settings)                | Значение                                                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Build → Custom Build Command  | `pnpm bot:build`                                                                                                 |
| Build → Watch Paths           | `/apps/bot-shelby/**`, `/packages/**`, `/package.json`, `/pnpm-lock.yaml`, `/pnpm-workspace.yaml`, `/turbo.json` |
| Deploy → Pre-deploy Command   | `pnpm -s bot:migrate && pnpm -s bot:check-schema`                                                                |
| Deploy → Custom Start Command | `pnpm -s bot:start`                                                                                              |
| Deploy → Replicas             | 1. Два процесса с одним токеном отвечают на кнопки дважды                                                        |
| Deploy → Overlap / Draining   | overlap 0 (старая копия останавливается раньше, чем стартует новая), draining 15 с                               |
| Deploy → Restart Policy       | On Failure, до 10 раз                                                                                            |

`-s` убирает из лога эхо команд pnpm (`$ …`): pnpm пишет его в stderr, и Railway красит такие строки красным. Ошибки скриптов и код выхода `-s` не скрывает.

Pre-deploy: сначала миграции, потом сверка. Если миграция упала или схема разошлась с `schema.ts`, деплой не стартует и работает прежняя версия.

**Variables** — как в [apps/bot-shelby/.env.example](../apps/bot-shelby/.env.example):

- `BOT_TOKEN`;
- `DATABASE_URL` — ссылка на приватный адрес MySQL того же проекта, например `${{MySQL.MYSQL_URL}}`;
- `ENDPOINT`, `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `REGION` — ссылки на переменные бакета (`${{Bucket.…}}`), при path-style ещё `S3_ADDRESSING_STYLE=path`;
- `SERVER_ID`, `OWNER_ID` можно не задавать: по умолчанию боевые;
- `BACKUP_KEEP` — по желанию, по умолчанию 14.

Volume не нужен: данные в MySQL, бэкапы в бакете.

В логах удачного деплоя:

- pre-deploy: `Новых миграций нет.` (или `Применена миграция …`), `Схема: …`, `Схема совпадает с базой.`;
- старт: `Загружено модулей: 29`, `Вошёл как …`, `Команды синхронизированы: 37 …`.

## Миграции схемы

Схемой базы владеет новый бот: `packages/db/src/schema.ts` и миграции Drizzle в `packages/db/drizzle/` (в git). Применённые миграции записаны в таблице `__drizzle_migrations`.

`0000_baseline` — схема, оставшаяся от старого бота (Alembic `0013_transport`). На боевой базе первый `bot:migrate` её не выполняет, а только помечает применённой. Пустую базу создаёт целиком. Таблица `alembic_version` осталась от старого бота: её не трогаем и не сверяем.

Как поменять схему:

1. Поправить `packages/db/src/schema.ts`.
2. `pnpm --filter @shelby/db db:generate --name <что_меняем>`: в `packages/db/drizzle/` появится новый SQL.
3. Прочитать SQL. В новой таблице дописать `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` (Drizzle их не пишет, тест `migrations.test.ts` проверит). Опасные шаги (удаление колонки, смена типа) лучше разнести по двум деплоям.
4. Если меняется таблица, которая попадает в бэкап, обновить схему снимка SQLite (`packages/db/src/sqlite-schema.ts`). Иначе новая колонка или таблица не попадёт в бэкап.
5. Перед деплоем с рискованной миграцией сделать бэкап: `/бэкап` → «Сделать сейчас» и `mysqldump --single-transaction --routines --triggers --set-gtid-purged=OFF <база> > prod-backup.sql`. DDL в MySQL не откатывается транзакцией: упавшая посередине миграция оставит базу наполовину изменённой.
6. Закоммитить схему и миграцию вместе. Pre-deploy применит её сам.

`drizzle-kit push` не используем: он меняет базу без файла миграции.

## Откат

Код: Railway → Deployments → Redeploy у предыдущего деплоя. Миграции назад не откатываются: если в откатываемом деплое была миграция, сначала проверь, что старый код с новой схемой работает (добавленные колонки и таблицы обычно не мешают, удалённые и переименованные — мешают).

Старый бот (Python): откат на него безопасен, только пока в базе нет миграций после `0000_baseline`. Первая же миграция Drizzle делает схему неизвестной для Alembic.
