# Shelby

Сайт и Discord-боты семьи Shelby и фракции EMS (GTA5 RP, Majestic). Монорепозиторий на TypeScript: Turborepo + pnpm.

План работ и контракт совместимости со старым ботом — [PLAN.md](PLAN.md). Что именно повторить по каждому модулю — [docs/bot-parity.md](docs/bot-parity.md). Перед работой над ботом прочитай его разделы «Главное требование: полная замена» и текущий шаг.

## Структура

- `apps/bot-shelby` — бот семьи на discord.js v14. Переписывается со старого Python-бота `D:\Development\Personal\medicine-bot` как полная замена: та же база, тот же токен, те же `custom_id`, команды, ключи настроек и переменные окружения.
- `apps/web` — сайт (Next.js), позже. `apps/bot-ems` — бот EMS, в конце.
- `packages/db` — схема Drizzle и клиент MySQL.
- `packages/core` — общая логика и схемы zod, без Discord (её использует и сайт).
- `packages/discord` — общий код для Discord: эмбеды, права, каналы.
- `packages/config` — общие tsconfig, ESLint (flat config), Prettier.
- `design/` — дизайн-система Shelby (`design/design-system/project/`: README, tokens.json) и макеты.

Внутренние пакеты `@shelby/*` экспортируют исходники `.ts` без сборки. Приложения собирают их в свой бандл (бот — tsup с `noExternal: [/^@shelby\//]`).

## Команды

```
pnpm install
pnpm build        # turbo build
pnpm typecheck
pnpm lint
pnpm test         # Vitest
pnpm format
pnpm --filter bot-shelby dev     # бот с перезапуском, читает apps/bot-shelby/.env
docker compose up -d mysql       # локальный MySQL 8.4: mysql://root:shelby@localhost:3306/shelby
pnpm --filter @shelby/db check-schema   # сверить схему Drizzle с базой из DATABASE_URL (только чтение)
```

## Правила

- TypeScript закреплён на 6.0: typescript-eslint пока не поддерживает 7.
- Discord ID хранить строками (BIGINT в базе), не number.
- До переключения (шаг 7 плана) не менять схему базы и не запускать `drizzle-kit push`/`migrate`.
- `.env` не читать, не выводить и не коммитить. В старом боте тоже.

## Деплой

Railway, без Dockerfile (Railpack). Настройки сервиса бота задаются в интерфейсе Railway, корень — корень репозитория:

- Build command: `pnpm turbo build --filter=bot-shelby`
- Start command: `pnpm --filter bot-shelby start`
- Watch paths: `apps/bot-shelby/**`, `packages/**`, `pnpm-lock.yaml` — иначе бот пересобирается при любом изменении в репозитории.
