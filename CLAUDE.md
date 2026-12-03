# Shelby

Сайт и Discord-боты семьи Shelby и фракции EMS (GTA5 RP, Majestic). Монорепозиторий на TypeScript: Turborepo + pnpm.

План работ и контракт совместимости со старым ботом — [PLAN.md](PLAN.md). Что именно повторить по каждому модулю — [docs/bot-parity.md](docs/bot-parity.md). Перед работой над ботом прочитай его разделы «Главное требование: полная замена» и текущий шаг.

## Структура

- `apps/bot-shelby` — бот семьи на discord.js v14. Переписан со старого Python-бота `D:\Development\Personal\medicine-bot` как полная замена (та же база, тот же токен, те же `custom_id`, команды, ключи настроек и переменные окружения) и уже работает на проде вместо него.
- `apps/web` — сайт (Next.js), позже. `apps/bot-ems` — бот EMS, в конце.
- `packages/db` — схема Drizzle, её миграции (`packages/db/drizzle/`) и клиент MySQL.
- `packages/core` — общая логика и схемы zod, без Discord (её использует и сайт).
- `packages/discord` — общий код для Discord: эмбеды, права, каналы.
- `packages/config` — общие tsconfig, ESLint (flat config), Prettier.
- `design/` — дизайн-система Shelby (`design/design-system/project/`: README, tokens.json) и макеты.

Бот устроен так (`apps/bot-shelby/src`):

- `framework/` — каркас вместо disnake: модуль = ког старого бота (`Module`: команды, слушатели событий, обработчики кнопок и форм, планировщики), маршрутизатор interaction'ов, ошибки как `BaseView` и `on_slash_command_error`, регистрация guild-команд.
- `modules/` — модули по одному на ког; список и порядок — `modules/index.ts`.
- Общее: `@shelby/core` (конфиг и ключи настроек, сгенерированные из старого бота, валидаторы, JSON в формате Python, S3 — `@shelby/core/storage`), `@shelby/db` (схема, настройки, логи), `@shelby/discord` (эмбеды, права, логгер).

Совместимость проверяется тестами против старого бота: `apps/bot-shelby/test/fixtures/old-commands.json` (JSON регистрации команд из disnake) и `packages/core/test/fixtures/python-parity.json` (ответы функций старого бота, генератор — `tools/parity/python_fixtures.py`). Схема SQLite для снимка бэкапа — `packages/db/src/sqlite-schema.ts` (сгенерирована `tools/parity/sqlite_schema.py` из миграций Alembic старого бота). Старый бот больше не меняется; при изменении схемы MySQL снимок правится вместе с ней.

Внутренние пакеты `@shelby/*` экспортируют исходники `.ts` без сборки. Приложения собирают их в свой бандл (бот — tsup с `noExternal: [/^@shelby\//]`), а сторонние библиотеки остаются внешними: всё, что нужно во время работы, должно быть в `dependencies` самого приложения.

## Команды

```
pnpm install
pnpm build        # turbo build
pnpm typecheck
pnpm lint
pnpm test         # Vitest
pnpm format
pnpm bot:dev                     # бот с перезапуском, читает apps/bot-shelby/.env
pnpm bot:build && pnpm bot:start:dev # сборка и запуск собранного бота с apps/bot-shelby/.env
docker compose up -d mysql       # локальный MySQL 8.4: mysql://root:shelby@localhost:3306/shelby
pnpm --filter @shelby/db db:generate --name <имя>   # миграция из правок schema.ts (packages/db/drizzle/)
pnpm bot:migrate:dev                    # применить миграции к базе из DATABASE_URL (packages/db/.env)
pnpm bot:check-schema:dev               # сверить схему Drizzle с базой из DATABASE_URL (только чтение)
TEST_DATABASE_URL=mysql://root:shelby@localhost:3306/shelby pnpm --filter @shelby/db test   # + тесты репозиториев на MySQL (очищают базу!)
```

## Правила

- TypeScript закреплён на 6.0: typescript-eslint пока не поддерживает 7.
- Discord ID хранить строками (BIGINT в базе), не number.
- Значения `settings` и `logs.metadata` — JSON в формате Python: читать `parseJson`, писать `dumpsPy` (`@shelby/core`), не `JSON.parse`/`JSON.stringify` — иначе испортятся 19-значные ID.
- Тексты, подписи, `custom_id` и имена команд переносить из старого бота дословно; что именно — `docs/bot-parity.md`.
- Схему базы менять только миграциями Drizzle: `schema.ts` → `db:generate` → проверить SQL (у новой таблицы дописать `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`) → закоммитить вместе. `drizzle-kit push` не использовать. Применяет миграции pre-deploy на Railway, не бот. Порядок — [docs/deploy.md](docs/deploy.md), «Миграции схемы».
- `.env` не читать, не выводить и не коммитить. В старом боте тоже. `.env` читают только скрипты `dev` и `*:dev`; прод-скрипты (`bot:start`, `bot:migrate`, `bot:check-schema`) берут переменные только из окружения.

## Деплой

Railway, без Dockerfile (Railpack). Настройки сервиса — в интерфейсе Railway (config-as-code не используем), корень — корень репозитория: сборка `pnpm bot:build`, pre-deploy `pnpm -s bot:migrate && pnpm -s bot:check-schema`, запуск `pnpm -s bot:start`, одна реплика без перекрытия деплоев. Переменные — `apps/bot-shelby/.env.example`. Подробно, миграции и откат — [docs/deploy.md](docs/deploy.md).
