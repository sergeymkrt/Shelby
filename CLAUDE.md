# Shelby

Сайт и Discord-боты семьи Shelby и фракции EMS (GTA5 RP, Majestic). Монорепозиторий на TypeScript: Turborepo + pnpm.

План работ и что осталось — [PLAN.md](PLAN.md). Сайт и бот EMS: этапы, правила и открытые вопросы — [docs/site-plan.md](docs/site-plan.md), ТЗ — [docs/spec/ems-site-spec.md](docs/spec/ems-site-spec.md). Что умеет бот семьи по модулям (команды, `custom_id`, ключи настроек, таблицы) — [docs/bot-modules.md](docs/bot-modules.md). Деплой, миграции, бэкап и восстановление — [docs/deploy.md](docs/deploy.md).

## Структура

- `apps/bot-shelby` — бот семьи на discord.js v14, на проде. Переписан со старого Python-бота (`medicine-bot`, архивирован) как полная замена: та же база, те же `custom_id`, команды, ключи настроек и переменные окружения.
- `apps/web` — сайт (Next.js 16, App Router), сначала раздел EMS, потом семья. Каталог страниц — `src/lib/pages.ts`, оболочка — `src/components/shell/`. `apps/bot-ems` — бот отдельного Discord-сервера EMS: кэш участников и ролей сервера в `ems_*`, из которого сайт решает, кто сотрудник. Вход на сайт — Better Auth через Discord (`apps/web/src/lib/auth.ts`), кто открыл страницу — `getViewer()` (`src/lib/viewer.ts`), можно ли ему действие — `checkEms()` (`src/lib/rights.ts`, функция прав `emsCan` из `@shelby/core/site`); сайт берёт из `@shelby/db` вход `@shelby/db/site` (без миграций). Тексты страниц — блоки `site_content`, их правит техадминистратор в режиме ✎ (`src/components/content/`, что на какой странице — `src/content/pages.ts`). Уведомления — `notify()` из `@shelby/db` (`repos/site.ts`): на сайте и в ЛС через очередь `ems_outbox`, которую доставляет бот EMS (`apps/bot-ems/src/outbox.ts`). Формы — движок: схема, проверка ответов и статусы заявок в `@shelby/core/site` (`forms.ts`), таблицы `ems_forms`/`ems_submissions`/… и запросы — `packages/db/src/repos/forms.ts`, на сайте — `src/lib/forms.ts` (кто что может с заявкой), `src/lib/form-actions.ts` (подача, загрузка файлов, решения), `src/components/forms/`; конструктор — `/admin/forms`, подача — `/ems/forms/[slug]`, результат — `/r/[token]`. Публичный EMS: устав со шпаргалками и прейскурант — проверки в `@shelby/core/site` (`public-ems.ts`), запросы — `packages/db/src/repos/public-ems.ts`, на сайте — `src/lib/charter-actions.ts`, `src/lib/price-actions.ts`, `src/lib/public-ems.ts` (кто правит, список руководства), страницы `/ems/info`, `/ems/charter`, `/ems/prices`, `/ems/leadership`. Ранги и отчёты на повышение: правила (какой отчёт кому, стандартные формы) — `@shelby/core/site` (`ranks.ts`), запросы — `packages/db/src/repos/ranks.ts`, на сайте — `src/lib/ranks.ts`, `src/lib/rank-actions.ts`, страницы `/ems/me/rank` и `/ems/work/personnel`. Проверка отчётов (этап 8): доказательства, оценки 👍/👎, команда `/повышение`, окно недельника и стандартные недельники — `@shelby/core/site` (`reports.ts`), бронь 30 минут — `isTakeStale` (`forms.ts`), запросы — `packages/db/src/repos/reports.ts`, на сайте — `src/lib/reports.ts` (реестр по правам), `rateEvidence` в `src/lib/form-actions.ts`, `src/components/reports/`, страницы `/ems/work/reports`, `/ems/work/reports/[id]`, `/ems/work/instructor`, `/ems/work/highstaff`. Нормативы (Ж4): наборы и проверка — `@shelby/core/site` (`norms.ts`), баллы — `evidencePoints` (`reports.ts`, вес — в вопросе формы), запросы — `packages/db/src/repos/norms.ts`, на сайте — `src/lib/norms.ts`, `norm-actions.ts`, `src/components/norms/`, страница `/admin/norms`. Журнал служебных действий (§9.6): виды и недели — `@shelby/core/site` (`actions.ts`), запись в транзакции решения — `recordEmsAction`/`cancelEmsActions` (`packages/db/src/repos/actions.ts`, вызываются из `changeEmsSubmission` и `setEmsRank`), на сайте — `src/lib/ems-actions.ts`, `src/components/actions/`, страница `/ems/work/actions`. Взыскания (Г5а, этап 9): виды, ступени, сроки и настройки — `@shelby/core/site` (`punishments.ts`), запросы — `packages/db/src/repos/punishments.ts` (просрочку помечает бот EMS — `flagOverduePunishments`), на сайте — `src/lib/punishments.ts` (права), `punishment-actions.ts`, `src/components/discipline/`, страницы `/ems/work/discipline` и `/ems/me/discipline`; ссылка на загрузку фото и видео — `issueMediaUpload` (`src/lib/uploads.ts`). Отсутствия (Г5б, В8): виды, проверка заявки, продление и согласования отпуска HighStaff — `@shelby/core/site` (`absences.ts`), запросы — `packages/db/src/repos/absences.ts`, на сайте — `src/lib/absences.ts` (права, кто рассматривает), `absence-actions.ts`, `src/components/absences/`, страницы `/ems/work/absences` и `/ems/me/absences`; время в формах — МСК (`parseMskLocal`/`toMskLocal`). Контроль работы (Д6, Г5в): проверки и настройки — `@shelby/core/site` (`work.ts`), права — объект `work` в `emsCan` (`organizerId` — сверка организатора по ID), запросы — `packages/db/src/repos/work.ts` (просрочку ответа помечает бот EMS — `flagOverdueWorkRequests`), на сайте — `src/lib/work.ts`, `work-actions.ts`, `src/components/work/`, страницы `/ems/work/control` и `/ems/me/work`. Лицензии (Б5) и документы (Б3): проверки — `@shelby/core/site` (`licenses.ts`, `docs.ts`), запросы — `packages/db/src/repos/licenses.ts` и `docs.ts`, на сайте — `src/lib/licenses.ts`, `license-actions.ts`, `docs.ts`, `doc-actions.ts`, страницы `/ems/licenses` и `/ems/documents`; загрузка файла в бакет из браузера — `src/lib/put-file.ts`. Кабинет EMS (этап 7): база знаний — `@shelby/core/site` (`kb.ts`: разделы, разметка статьи `parseKbBody`), запросы — `packages/db/src/repos/kb.ts`, на сайте — `src/lib/kb.ts`, `kb-actions.ts`, `src/components/kb/`, страницы `/ems/kb` и `/ems/<отдел>/kb`; главная `/ems/home` — `src/lib/home.ts` (ролевые блоки), состояние блоков — `site_user_prefs` (`getUserPref`/`setUserPref`); инструменты `/ems/tools` и главные отделов (`src/components/ems-dept/`) — ссылки ✎ в `src/content/pages.ts`. Экзамены и лекции (этап 10): поток, настройки отдела и проверки — `@shelby/core/site` (`exams.ts`), права — `exams-*` в `emsCan` (IN ведёт DI), запросы — `packages/db/src/repos/exams.ts` (напоминание за 15 минут шлёт бот EMS — `remindEmsExams`), на сайте — `src/lib/exams.ts`, `exam-actions.ts`, `src/components/exams/`, страницы `/ems/me/exams`, `/ems/work/exams`, `/ems/exams/[id]`; голосовые каналы — `listEmsChannels(db, "voice")`. График проверок PSID (этап 10, Q10): настройки, проверка слота и результата, недели МСК — `@shelby/core/site` (`psid-checks.ts`), права — объект `checks` в `emsCan`, запросы — `packages/db/src/repos/psid-checks.ts` (правка слота — новая запись вместо старой; напоминание и пост в канал шлёт бот EMS — `remindEmsPsidChecks`), на сайте — `src/lib/psid-checks.ts`, `psid-actions.ts`, `src/components/psid/`, страница `/ems/psid/checks` и мини-график на `/ems/psid`; упоминание роли в посте — `mentionRoles` в сообщении очереди. Колонка `ems_ranks.rank` — зарезервированное слово MySQL: в ручном SQL брать в обратные кавычки.
- `packages/db` — схема Drizzle, её миграции (`packages/db/drizzle/`) и клиент MySQL.
- `packages/core` — общая логика и схемы zod, без Discord (её использует и сайт).
- `packages/discord` — общий код для Discord: эмбеды, права, каналы.
- `packages/ui` — компоненты сайта на shadcn/ui и Tailwind v4; `src/styles/tokens.css` генерируется из `design/design-system/project/tokens.json` (`pnpm --filter @shelby/ui tokens`), руками не править.
- `packages/config` — общие tsconfig, ESLint (flat config), Prettier.
- `design/` — дизайн-система Shelby (`design/design-system/project/`: README, tokens.json) и макеты.
- `.github/workflows/ci.yml` — CI на каждый push в main и PR: формат, линтер, типы, сборка бота и сайта, миграции на пустой MySQL со сверкой схемы, все тесты (с MySQL).

Бот устроен так (`apps/bot-shelby/src`):

- `framework/` — каркас вместо disnake: модуль = ког старого бота (`Module`: команды, слушатели событий, обработчики кнопок и форм, планировщики), маршрутизатор interaction'ов, ошибки как `BaseView` и `on_slash_command_error`, регистрация guild-команд.
- `modules/` — модули по одному на ког; список и порядок — `modules/index.ts`.
- Общее: `@shelby/core` (конфиг и ключи настроек, сгенерированные из старого бота, валидаторы, JSON в формате Python, S3 — `@shelby/core/storage`), `@shelby/db` (схема, миграции, настройки, логи, схема снимка бэкапа), `@shelby/discord` (эмбеды, права, логгер).

Поведение старого бота закреплено замороженными образцами: `apps/bot-shelby/test/fixtures/old-commands.json` (JSON регистрации команд из disnake) и `packages/core/test/fixtures/python-parity.json` (ответы функций старого бота). Если тест с ними падает, это изменение видимого поведения: менять образец, только если так и задумано. Бэкап (`apps/bot-shelby/src/shared/backup.ts`) — снимок SQLite, схема которого строится из `schema.ts`.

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
pnpm bot:restore:dev <latest|backups/….db.gz|файл> [--replace]   # восстановить базу из снимка бэкапа
pnpm web:dev                     # сайт на http://localhost:3000, читает apps/web/.env (без него — только гость)
pnpm ems:dev                     # бот EMS с перезапуском, читает apps/bot-ems/.env
pnpm web:build && pnpm web:start # сборка и запуск сайта как на Railway
TEST_DATABASE_URL=mysql://root:shelby@localhost:3306/shelby pnpm test   # + тесты на MySQL (очищают базу! бэкап — в <база>_backup_test)
```

## Правила

- TypeScript закреплён на 6.0: typescript-eslint пока не поддерживает 7.
- Discord ID хранить строками (BIGINT в базе), не number.
- Значения `settings` и `logs.metadata` — JSON в формате Python: читать `parseJson`, писать `dumpsPy` (`@shelby/core`), не `JSON.parse`/`JSON.stringify` — иначе испортятся 19-значные ID.
- `custom_id` постоянных панелей и префиксы компонентов не менять: старые сообщения с кнопками остаются в каналах. Добавил или поменял команду, кнопку, ключ настройки, планировщик — поправь раздел модуля в `docs/bot-modules.md`.
- Схему базы менять только миграциями Drizzle: `schema.ts` → `db:generate` → проверить SQL (у новой таблицы дописать `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`) → закоммитить вместе. `drizzle-kit push` не использовать. Применяет миграции pre-deploy на Railway, не бот. Порядок — [docs/deploy.md](docs/deploy.md), «Миграции схемы».
- `.env` не читать, не выводить и не коммитить. `.env` читают только скрипты `dev` и `*:dev`; прод-скрипты (`bot:start`, `bot:migrate`, `bot:check-schema`, `bot:restore`) берут переменные только из окружения.
- Сайт: правила — раздел «Правила сайта» в [docs/site-plan.md](docs/site-plan.md). Главное: права проверяет сервер одной функцией из `@shelby/core`; таблицы EMS — `ems_*`; в Discord сайт пишет только через очередь, которую доставляет бот; вопросы форм и нормативы не выдумывать, а спрашивать; цвета и стиль — из дизайн-системы Shelby, из ТЗ берём только функционал. Закончил пункт этапа — отметь его в плане.
- `*.sql` в `.gitignore` (дампы): миграции в `packages/db/drizzle/` — исключение, проверь, что новая миграция попала в `git status`.

## Деплой

Railway, без Dockerfile (Railpack). Настройки сервиса — в интерфейсе Railway (config-as-code не используем), корень — корень репозитория: сборка `pnpm bot:build`, pre-deploy `pnpm -s bot:migrate && pnpm -s bot:check-schema`, запуск `pnpm -s bot:start`, одна реплика без перекрытия деплоев. Переменные — `apps/bot-shelby/.env.example`. Подробно — [docs/deploy.md](docs/deploy.md).
