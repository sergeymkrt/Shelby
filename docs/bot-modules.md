# Справочник бота семьи по модулям

Что умеет `apps/bot-shelby`: по разделу на модуль — команды, компоненты с `custom_id`, слушатели событий, планировщики, ключи настроек, таблицы и действия логов. Бот переписан со старого Python-бота (`medicine-bot`, коммит `a109b1e`) как полная замена и с 2026-12-03 работает на проде вместо него; строка «Старый бот» в разделе — откуда переносились тексты.

Список не генерируется: добавляешь или меняешь команду, кнопку, ключ настройки или планировщик — поправь раздел модуля.

## Сводка

- Модулей: 32 (29 — по разделу на каждый ког из `COGS` в `bot.py`, и новые `panels`, `promotions`, `site`).
- Слэш-команд: 51 конечная (из них 17 подкоманд в 4 группах: `/чс`, `/контракты`, `/ник`, `/баллы`).
- Планировщиков `tasks.loop`: 7 (+ отложенное обновление состава и паузы 1,5 с перед чтением журнала аудита).
- Таблиц: 32, ключей настроек: 59 + лог-каналы `log_<категория>_channel_id`. Для сайта бот ещё пишет `family_*` (модуль `site`).

## Общие правила

Что касается всех модулей. Перенесено из старого бота и должно сохраняться: на старых сообщениях в каналах остались его панели и кнопки.

- Команды регистрируются на сервере `SERVER_ID` (guild-команды), имена, описания, параметры и ограничения — как в таблицах ниже.
- Параметры с русскими именами; общие фабрики `utils/params.py`: `участник` (пользователь), `причина` (текст, max_length=500), `количество`.
- Глобальная проверка «Доступ к командам» (`command_access` = `{"баллы выдать": [role_id]}`): если у команды выбраны роли, её используют только они, владелец и «Администратор».
- Права (`utils/permissions.py`): `is_management`, `can_moderate` (руководство), `can_handle_applications` (руководство, рекрутёры, Chief), `can_take_over_applications` (Chief и руководство), `can_blacklist` (+ `blacklist_role_ids`), `can_points` (= `can_moderate`), `is_recruiter`, `is_high_staff` (старший состав, `high_staff_role_ids`), `can_create_tasks` (руководство и старший состав), `is_owner`. Право Discord «Администратор» считается руководством.
- Команды, доступ к которым «Доступ к командам» не меняет (`OWNER_ONLY_COMMANDS`): `/правила-загрузить` — только владелец, `/настройки` и `/бэкап` — руководство (чтобы руководство не закрыло их само себе). `/бэкап` до 2026-12-03 был только у владельца.
- Защита владельца (`OWNER_PROTECTED`): выговор, мут, кик, бан, снятие баллов, ЧС на владельца отклоняются.
- Служебные ответы — ephemeral. Ошибки в кнопках и формах ловятся как в `BaseView` / `BaseModal` (`utils/ui.py`): лог с трейсбеком и `error_reply` пользователю.
- Эмбеды `base/success/error/info/warning/dark` (`utils/embeds.py`), цвета `config.COLORS`, футер «Shelby», время МСК.
- Логгер (`utils/logger.py`): запись в `logs`, консоль и лог-канал категории; если своего канала нет — общий `log_default_channel_id`, кроме шумных `commands`, `voice`, `messages`. Подписи действий — `config.LOG_ACTION_LABELS`, категорий — `LOG_CATEGORY_LABELS`.
- Каналы (`utils/channels.py`): отправка в канал, в форум (новой публикацией), в публикацию форума; правка сообщения в архивной ветке её разархивирует.
- Валидаторы (`utils/validators.py`): `sanitize_single_line`, `sanitize_thread_name`, `parse_duration`, `parse_age`, `parse_user_id` — весь ввод пользователя проходит через них перед записью в базу или в название ветки.
- Время в базе — ISO-строка МСК (`nowIso` в `@shelby/db`).
- Кнопки с id внутри обрабатываются по префиксу `custom_id` (а не persistent view) и работают после перезапуска.

### Чем discord.js отличается от disnake старого бота

- Колбэк родительской команды (`/баллы`, `/ник`, `/чс`, `/контракты`) выполняется перед каждой подкомандой. Во всех группах там `pass`, поэтому в discord.js переносить нечего.
- Синхронизация команд автоматическая (`test_guilds=[SERVER_ID]`): disnake перезаписывает набор guild-команд при подключении. Новый бот должен регистрировать ровно тот же набор, иначе пропадут или задвоятся команды.
- Persistent view (`bot.add_view`) — понятия нет в discord.js: обработчик выбирается по `custom_id` в `interactionCreate`. Таких view три в verification и одна в tempvoice.
- `on_button_click` / `on_dropdown` / `on_modal_submit` — глобальные слушатели, каждый модуль сам отфильтровывает свой префикс. В discord.js — общий роутер по префиксу.
- `cog_slash_command_error` в контрактах возвращает `True`, если ошибку обработал, иначе срабатывает общий обработчик.
- Defer у компонента с последующим `edit_original_response` идёт с `with_message=True`: ответ — новое эфемерное сообщение, а не правка сообщения с кнопками.
- `max_messages=10000` — общий кэш сообщений; в discord.js лимит кэша на канал.
- `tasks.loop` стартует при загрузке кога; первый прогон сразу, затем по интервалу.
- Модалки с компонентом `Label` и загрузкой файла (`FileUpload`) — в форме отчёта контрактов (в bphelp — только `Label` с одним полем, с коммита `134a4c0`).

## Разделы `/настройки` по модулям

Код разделов — `apps/bot-shelby/src/modules/settings/`.

| Раздел                  | Ключ раздела  | Модуль                                |
| ----------------------- | ------------- | ------------------------------------- |
| Каналы                  | `main`        | verification                          |
| Семейные роли           | `family`      | verification                          |
| Руководство и рекрутёры | `staff`       | core (права)                          |
| Автороли                | `autoroles`   | autoroles                             |
| Фракции                 | `factions`    | verification                          |
| Новости и ЛС            | `news`        | news, verification (приветствие в ЛС) |
| Временные каналы        | `tempvoice`   | tempvoice                             |
| Чёрный список           | `blacklist`   | blacklist                             |
| Предложения             | `suggestions` | suggestions                           |
| Смена ника и фракции    | `changes`     | changerequests                        |
| Повышение               | `promotions`  | promotions                            |
| Состав                  | `roster`      | roster                                |
| Панель дел              | `casepanel`   | casefiles                             |
| Дни рождения            | `birthdays`   | birthdays                             |
| Задачи                  | `tasks`       | tasks                                 |
| Помощь с БП             | `bphelp`      | bphelp                                |
| Транспорт               | `transport`   | transport                             |
| Наказания и баллы       | `punish`      | moderation, points                    |
| Фильтр слов             | `wordfilter`  | wordfilter                            |
| Доступ к командам       | `access`      | core (права)                          |
| Логи                    | `logs`        | core (логгер)                         |
| Правила                 | `rules`       | rules                                 |

## 1. core — служебные команды и обработка ошибок

Код: `apps/bot-shelby/src/modules/core.ts`. Старый бот: `cogs/core.py`, `bot.py`

Служебные команды. `/бот` показывает связь, базу, модули, версии, раздел «🩺 Здоровье» (руководство: состояние бэкапа, ошибки за сутки, планировщики) и «🪣 Хранилище». Версия берётся из `RAILWAY_GIT_COMMIT_SHA` / `GIT_COMMIT_SHA`, окружение — из `RAILWAY_ENVIRONMENT_NAME`.

**Команды**

| Команда   | Параметры | Права                       | Описание                                    |
| --------- | --------- | --------------------------- | ------------------------------------------- |
| `/пинг`   | —         | все (+ «Доступ к командам») | Проверить задержку бота                     |
| `/аптайм` | —         | все (+ «Доступ к командам») | Сколько времени работает бот                |
| `/бот`    | —         | все (+ «Доступ к командам») | Состояние бота: связь, база, модули, версии |
| `/сервер` | —         | все (+ «Доступ к командам») | Информация о сервере                        |
| `/помощь` | —         | все (+ «Доступ к командам») | Список основных команд                      |

**Ключи настроек**: `backup_status`

**Таблицы**: `logs`, `settings`

**Логи** (категория/действие): `errors/command_sync_error`, `errors/event_error`, `errors/slash_command_error`

**Особенности**

- `bot.py`: глобальная проверка `command_access_check` для всех слэш-команд («Доступ к командам»).
- `on_slash_command_error`: `CheckFailure` → текст ошибки (или «Недостаточно прав.»), `BotMissingPermissions` → «У бота нет прав.», остальное → `log_exception("slash_command_error")` и «Произошла ошибка бота.». Ответ ephemeral, таймаут interaction глушится.
- `on_error`: необработанные исключения в событиях → `log_exception("event_error")`.
- После синхронизации команд бот сверяет число команд на сервере и пишет предупреждение, если их меньше.

## 2. settings — панель `/настройки`

Код: `apps/bot-shelby/src/modules/settings.ts`, `apps/bot-shelby/src/modules/settings/`. Старый бот: `cogs/settings.py`

Одна команда (руководство, `is_management`), эфемерная панель с разделами. Панель не persistent: после таймаута открывается заново, поэтому её `custom_id` можно менять. Разделы переносятся вместе со своими модулями (таблица ниже).

**Команды**

| Команда      | Параметры                                                        | Права           | Описание                       |
| ------------ | ---------------------------------------------------------------- | --------------- | ------------------------------ |
| `/настройки` | `раздел` (строка, необяз., с подсказками) — Какой раздел открыть | `is_management` | Панель управления ботом Shelby |

Разделы панели — в таблице «Разделы `/настройки` по модулям» выше.

**Компоненты (`custom_id`)**

Эфемерные панели и поля форм: `json`, `limit`, `minutes`, `name`, `text`, `time`, `timeout`, `words`

Модалки: `WelcomeDmModal`, `VerifyCooldownModal`, `VehicleModal`, `TransportLimitModal`, `TempVoiceModal`, `BirthdayModal`, `PunishModal`, `WordFilterModal`, `RulesModal`

**Ключи настроек**: `autorole_ids`, `birthday_channel_id`, `birthday_text`, `birthday_time`, `blacklist_channel_id`, `blacklist_message_ids`, `blacklist_notify_channel_id`, `blacklist_ping`, `blacklist_role_ids`, `blacklist_show_reason`, `bp_help_forum_id`, `bp_help_panel_id`, `change_requests_channel_id`, `chief_recruiter_id`, `command_access`, `faction_roles`, `family_extra_role_ids`, `family_role_id`, `high_staff_role_ids`, `low_points_role_ids`, `management_alert_channel_id`, `management_role_ids`, `news_channel_id`, `punishments`, `punish_alert_channel_id`, `recruiter_role_ids`, `roster_roles`, `roster_channel_id`, `roster_message_ids`, `rules_messages`, `rules_text`, `suggestions_channel_id`, `tasks_forum_id`, `task_assignee_role_ids`, `task_assignee_user_ids`, `temp_voice_category_id`, `temp_voice_creator_id`, `temp_voice_limit`, `temp_voice_name`, `transport_channel_id`, `transport_limit`, `transport_message_id`, `verify_channel_id`, `verify_cooldown_minutes`, `warnings_list_channel_id`, `warnings_list_message_ids`, `welcome_channel_id`, `welcome_dm_enabled`, `welcome_dm_text`, `word_filter`, `word_filter_exempt_role_ids`

**Таблицы**: `applications`, `blacklist`, `settings`, `temp_voice_channels`, `users`, `vehicle_bookings`, `vehicles`, `warnings`

**Логи** (категория/действие): `settings/command_access_changed`, `transport/vehicle_added`, `transport/vehicle_updated`, `transport/vehicle_deleted`

**Особенности**

- Параметр `раздел` открывает панель сразу на нужном разделе: подсказки ищут по названиям и описаниям (`settings/search.ts`). Введён текст без выбора подсказки — открывается самый подходящий раздел, не нашлось — обзор.
- Каждое действие в панели перепроверяет права (`interaction_check`): не руководство — «Менять настройки может только руководство.».
- До коммита `0290381` (2026-12-02) панель была только у владельца.
- Если сообщения панели уже нет (закрыли или удалили канал/ветку, где её открыли), результат действия приходит отдельным эфемерным ответом (`1e765bd`).
- В разделе «Руководство и рекрутёры» — список ролей старшего состава (HS) в ряду 4 (`a109b1e`).

## 3. rules — правила

Код: `apps/bot-shelby/src/modules/rules.ts`. Старый бот: `cogs/rules.py`, `utils/rules.py`, `utils/message_json.py`

Правила хранятся как список сообщений в формате Discohook (`RULES_MESSAGES`); старый текстовый формат `RULES_TEXT` читается для совместимости. `/правила-загрузить` — файл JSON, только владелец.

**Команды**

| Команда              | Параметры                                                     | Права                       | Описание                                           |
| -------------------- | ------------------------------------------------------------- | --------------------------- | -------------------------------------------------- |
| `/правила`           | —                                                             | все (+ «Доступ к командам») | Показать правила семьи Shelby                      |
| `/панель-правил`     | —                                                             | `can_moderate`              | Выложить панель правил в текущий канал             |
| `/правила-загрузить` | `файл` (файл) — Файл .json с сообщением или списком сообщений | владелец                    | Загрузить правила из JSON-файла (формат Discohook) |

Раздел `/настройки`: «Правила»

**Ключи настроек**: `rules_messages`, `rules_text`

**Таблицы**: `settings`

**Логи** (категория/действие): `settings/rules_reset`, `settings/rules_updated`

## 4. say — сообщение от лица бота

Код: `apps/bot-shelby/src/modules/say.ts`. Старый бот: `cogs/say.py`

JSON Discohook параметром, файлом или в форме; текст не с `{`/`[` уходит как есть. Пишет в текущий канал, ветку или публикацию форума.

**Команды**

| Команда | Параметры                                                                                                                                   | Права          | Описание                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------ |
| `/say`  | `json` (текст, необяз., max_length=6000) — JSON сообщения (пусто — откроется форма)<br>`файл` (файл, необяз.) — Или .json-файл с сообщением | `can_moderate` | Отправить сообщение от лица бота сюда (JSON Discohook) |

**Компоненты (`custom_id`)**

Эфемерные панели и поля форм: `json`

Модалки: `SayModal`

**Логи** (категория/действие): `news/say_sent`

## 5. news — `/новость`

Код: `apps/bot-shelby/src/modules/news.ts`. Старый бот: `cogs/news.py`

Форма новости → сообщение в канал новостей с упоминанием семейной роли (параметр «пинг»).

**Команды**

| Команда    | Параметры                                                                                                                                                  | Права          | Описание                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------- |
| `/новость` | `канал` (текстовый канал, необяз.) — Куда отправить (по умолчанию канал новостей из настроек)<br>`пинг` (да/нет, по умолч. True) — Упомянуть семейную роль | `can_moderate` | Опубликовать новость от лица бота с упоминанием семьи |

**Компоненты (`custom_id`)**

Эфемерные панели и поля форм: `image`, `text`, `title`

Модалки: `NewsModal`

Раздел `/настройки`: «Новости и ЛС»

**Ключи настроек**: `family_role_id`, `news_channel_id`

**Таблицы**: `settings`

**Логи** (категория/действие): `news/news_posted`

## 6. autoroles — роли при входе

Код: `apps/bot-shelby/src/modules/autoroles.ts`. Старый бот: `cogs/autoroles.py`

Выдаёт роли из `AUTOROLES` каждому зашедшему.

**Слушатели событий**

- `on_member_join` (`cogs/autoroles.py`)

Раздел `/настройки`: «Автороли»

**Ключи настроек**: `autorole_ids`

**Логи** (категория/действие): `errors/autoroles_error`, `roles/autoroles_given`

## 7. audit — логи событий

Код: `apps/bot-shelby/src/modules/audit.ts`. Старый бот: `cogs/audit.py`, `utils/audit_log.py`, `utils/logger.py`

Логи вызовов команд, входа/выхода, смены ников и ролей, голосовых каналов (микрофон, звук). Кто переместил или отключил в войсе — по журналу аудита (`VoiceActorTracker`, счётчики `member_move` / `member_disconnect`). Пишет через логгер в таблицу `logs` и лог-каналы.

**Слушатели событий**

- `on_ready` (`cogs/audit.py`)
- `on_slash_command` (`cogs/audit.py`)
- `on_member_join` (`cogs/audit.py`)
- `on_member_remove` (`cogs/audit.py`)
- `on_member_update` (`cogs/audit.py`)
- `on_user_update` (`cogs/audit.py`)
- `on_voice_state_update` (`cogs/audit.py`)

Раздел `/настройки`: «Логи»

**Таблицы**: `logs`, `settings`

**Логи** (категория/действие): `commands/command_used`, `members/member_joined`, `members/member_left`, `nicknames/nick_changed`, `nicknames/username_changed`, `roles/member_roles_changed`

**Особенности**

- Журнал аудита читается с задержкой 1,5 с: запись появляется не сразу (`utils/audit_log.py`).

## 8. messagelog — логи удаления и изменения сообщений

Код: `apps/bot-shelby/src/modules/messagelog.ts`. Старый бот: `cogs/messagelog.py`

Raw-события удаления, массового удаления и правки. Текст удалённого известен только из кэша (`MAX_CACHED_MESSAGES = 10000`), иначе «нет в кэше бота». Сообщения ботов не логируются. Категория логов `messages`.

**Слушатели событий**

- `on_raw_message_delete` (`cogs/messagelog.py`)
- `on_raw_bulk_message_delete` (`cogs/messagelog.py`)
- `on_raw_message_edit` (`cogs/messagelog.py`)

**Логи** (категория/действие): `messages/message_deleted`, `messages/message_edited`, `messages/messages_bulk_deleted`

**Особенности**

- Кто удалил — по журналу аудита после паузы 1,5 с.
- В disnake кэш общий на 10 000 сообщений, в discord.js лимит задаётся на канал: 10 000 на канал, то есть сообщений помнится не меньше.

## 9. wordfilter — фильтр слов

Код: `apps/bot-shelby/src/modules/wordfilter.ts`. Старый бот: `cogs/wordfilter.py`, `utils/wordfilter.py`

Новые и изменённые сообщения: удалить, ЛС, тайм-аут, сообщить руководству (`WORD_FILTER`). Не трогает ботов, руководство, владельца, «Администратор» и роли-исключения.

**Слушатели событий**

- `on_message` (`cogs/wordfilter.py`)
- `on_message_edit` (`cogs/wordfilter.py`)

Раздел `/настройки`: «Фильтр слов»

**Ключи настроек**: `management_alert_channel_id`, `word_filter`, `word_filter_exempt_role_ids`

**Таблицы**: `settings`

**Логи** (категория/действие): `moderation/word_filter_hit`

**Особенности**

- Шаблоны: «слово», «начало*», фразы (`find_match`).

## 10. nicknames — ники

Код: `apps/bot-shelby/src/modules/nicknames.ts`. Старый бот: `cogs/nicknames.py`, `utils/nickname.py`

Ник «Ник в игре | Имя» из дела, исключения, история ников. Автовозврат ника при ручной смене; если ник поменял кто-то из руководства (по журналу аудита), новый ник становится исключением.

**Команды**

| Команда                 | Параметры                                                                                                                                    | Права          | Описание                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------------- |
| `/ник обновить`         | `участник` (участник)                                                                                                                        | `can_moderate` | Обновить ник по данным личного дела          |
| `/ник установить`       | `участник` (участник)<br>`ник` (текст, max_length=32) — Новый ник<br>`причина` (текст, max_length=500)                                       | `can_moderate` | Вручную установить ник и добавить исключение |
| `/ник исключить`        | `участник` (участник)<br>`ник` (текст, необяз., max_length=32) — Разрешённый ник (по умолчанию текущий)<br>`причина` (текст, max_length=500) | `can_moderate` | Добавить исключение для ника                 |
| `/ник снять-исключение` | `участник` (участник)                                                                                                                        | `can_moderate` | Снять исключение ника                        |
| `/ник исключения`       | —                                                                                                                                            | `can_moderate` | Список исключений ника                       |

**Слушатели событий**

- `on_member_update` (`cogs/nicknames.py`)

**Таблицы**: `nick_exceptions`, `nickname_history`, `users`

**Логи** (категория/действие): `errors/nickname_auto_error`, `errors/nickname_forbidden`, `nicknames/auto_restore`, `nicknames/exception_added`, `nicknames/exception_removed`, `nicknames/manual_set`, `nicknames/manual_update`

## 11. profiles — личные дела

Код: `apps/bot-shelby/src/modules/profiles.ts`. Старый бот: `cogs/profiles.py`, `utils/profile.py`

`/дело`, правка дела в модалке, заметки, история дела. `ensure_profile` заводит дело тем, у кого семейная роль, но нет анкеты.

**Команды**

| Команда             | Параметры                                                                 | Права          | Описание                                |
| ------------------- | ------------------------------------------------------------------------- | -------------- | --------------------------------------- |
| `/дело`             | `участник` (участник)                                                     | `can_moderate` | Показать личное дело участника          |
| `/дело-изменить`    | `участник` (участник)                                                     | `can_moderate` | Изменить данные личного дела            |
| `/заметка-добавить` | `участник` (участник)<br>`текст` (текст, max_length=1000) — Текст заметки | `can_moderate` | Добавить заметку в личное дело          |
| `/заметки`          | `участник` (участник)                                                     | `can_moderate` | Показать заметки личного дела           |
| `/история-дела`     | `участник` (участник)                                                     | `can_moderate` | Показать историю изменений личного дела |

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `med_profile_edit:{user_id}`

Модалки: `ProfileEditModal`

**Ключи настроек**: `family_role_id`

**Таблицы**: `case_history`, `case_notes`, `settings`, `users`, `warnings`

**Логи** (категория/действие): `cases/note_added`, `cases/profile_created_auto`, `cases/profile_updated`

**Особенности**

- `/дело` и команды заметок делают defer: ответ может занять больше 3 секунд.

## 12. casefiles — панель дел

Код: `apps/bot-shelby/src/modules/casefiles.ts`. Старый бот: `cogs/casefiles.py`, `utils/casefiles.py`

Публичная кнопка «📁 Открыть панель дел» → эфемерный список по 25 с пагинацией, поиск по нику, имени, статику, Discord ID, username. Только руководство.

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `case:open`
- `case:show:{r['discord_id']}`

Эфемерные панели и поля форм: `casefiles_search`, `query`

Модалки: `CaseSearchModal`

**Слушатели событий**

- `on_button_click` (`cogs/casefiles.py`)

Раздел `/настройки`: «Панель дел»

**Таблицы**: `users`

**Логи** (категория/действие): `errors/view_error`

**Особенности**

- Поиск идёт в Python, а не в SQL (кириллица в SQLite). На MySQL можно искать в SQL, но результат должен совпасть.

## 13. points — баллы

Код: `apps/bot-shelby/src/modules/points.ts`. Старый бот: `cogs/points.py`

`/баллы`: смотреть (свои — без прав), выдать, снять, установить, история. Баллы меняются только через `change_points` в одной транзакции с историей.

**Команды**

| Команда             | Параметры                                                                          | Права                            | Описание                 |
| ------------------- | ---------------------------------------------------------------------------------- | -------------------------------- | ------------------------ |
| `/баллы смотреть`   | `участник` (участник, необяз.)                                                     | свои — все; чужие — `can_points` | Посмотреть баллы         |
| `/баллы выдать`     | `участник` (участник)<br>`количество` (целое)<br>`причина` (текст, max_length=500) | `can_points`                     | Выдать баллы             |
| `/баллы снять`      | `участник` (участник)<br>`количество` (целое)<br>`причина` (текст, max_length=500) | `can_points`                     | Снять баллы              |
| `/баллы установить` | `участник` (участник)<br>`количество` (целое)<br>`причина` (текст, max_length=500) | `can_points`                     | Установить баланс баллов |
| `/баллы история`    | `участник` (участник)                                                              | `can_points`                     | История баллов           |

**Таблицы**: `points_history`, `users`

**Особенности**

- Владельца нельзя лишить баллов (`OWNER_PROTECTED`).

## 14. moderation — выговоры и наказания

Код: `apps/bot-shelby/src/modules/moderation.ts`. Старый бот: `cogs/moderation.py`, `utils/punishments.py`

Выговор со сроком («1 сек / 2 мин / 3 ч / 4 д / 5 н») и доказательствами, `/выговоры` без участника — панель всех активных, снятие, мут, кик, бан, разбан. Планировщик раз в минуту снимает истёкшие выговоры и обновляет список выговоров в канале. Списание баллов за выговор, уведомление о малом числе баллов.

**Команды**

| Команда          | Параметры                                                                                                                                                                                                                                            | Права          | Описание                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------- |
| `/выговор`       | `участник` (участник)<br>`причина` (текст, max_length=500)<br>`срок` (текст, необяз.) — Через сколько снимется: 1 сек, 2 мин, 3 ч, 4 д, 5 н (пусто — бессрочно)<br>`доказательства` (текст, необяз., max_length=500) — Ссылки на скриншоты или видео | `can_moderate` | Выдать выговор                        |
| `/выговоры`      | `участник` (участник, необяз.)                                                                                                                                                                                                                       | `can_moderate` | Активные выговоры: участника или всех |
| `/снять-выговор` | `id` (целое, gt=0) — Номер выговора из /выговоры<br>`причина` (текст, max_length=500)                                                                                                                                                                | `can_moderate` | Снять выговор по ID                   |
| `/мут`           | `участник` (участник)<br>`длительность` (текст) — Например: 10m, 1h, 1d, 10мин, 1час (до 28 дней)<br>`причина` (текст, max_length=500)                                                                                                               | `can_moderate` | Выдать мут (таймаут)                  |
| `/размут`        | `участник` (участник)<br>`причина` (текст, max_length=500)                                                                                                                                                                                           | `can_moderate` | Снять таймаут                         |
| `/кик`           | `участник` (участник)<br>`причина` (текст, max_length=500)                                                                                                                                                                                           | `can_moderate` | Кикнуть участника                     |
| `/бан`           | `участник` (участник)<br>`причина` (текст, max_length=500)<br>`удалить-дней` (целое, по умолч. 0, ge=0, le=7) — Удалить сообщения за N дней (0–7)                                                                                                    | `can_moderate` | Забанить участника                    |
| `/разбан`        | `id` (текст) — ID пользователя или упоминание<br>`причина` (текст, max_length=500)                                                                                                                                                                   | `can_moderate` | Разбанить по ID                       |

**Слушатели событий**

- `on_member_update` (`cogs/moderation.py`)
- `on_member_ban` (`cogs/moderation.py`)

**Планировщики**

- `expiry`: `tasks.loop(minutes=1)` (`cogs/moderation.py`)

Раздел `/настройки`: «Наказания и баллы»

**Ключи настроек**: `low_points_role_ids`, `management_alert_channel_id`, `punishments`, `punish_alert_channel_id`, `warnings_list_channel_id`, `warnings_list_message_ids`

**Таблицы**: `case_history`, `points_history`, `settings`, `users`, `warnings`

**Логи** (категория/действие): `errors/alert_failed`, `errors/event_error`, `moderation/member_banned`, `moderation/member_kicked`, `moderation/member_unbanned`, `moderation/owner_protected`, `moderation/timeout_added`, `moderation/timeout_removed`, `points/low_points_alert`, `points/points_removed`, `warnings/three_warnings_alert`, `warnings/warning_expired`, `warnings/warning_issued`, `warnings/warning_removed`

**Особенности**

- Владелец защищён: выговор, мут, кик, бан на него отклоняются; тайм-аут и бан, выданные ему через Discord, бот снимает сам (`on_member_update`, `on_member_ban`).
- Выговоры ушедших участников скрываются из списка.

## 15. blacklist — чёрный список

Код: `apps/bot-shelby/src/modules/blacklist.ts`. Старый бот: `cogs/blacklist.py`, `utils/blacklist.py`

`/чс`: занести (по статику и/или Discord ID, причина обязательна), изменить, вынести, проверить. Список в канале ЧС обновляется сам. При входе человека из ЧС — уведомление руководству и рекрутёрам, кика нет.

**Команды**

| Команда         | Параметры                                                                                                                                                                                                                                                                                                  | Права                                                      | Описание                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| `/чс занести`   | `причина` (текст, max_length=1000) — За что (обязательно)<br>`статик` (текст, необяз., max_length=64) — Статик в игре<br>`discord-id` (текст, необяз., max_length=32) — Discord ID или упоминание (можно и без сервера)<br>`доказательства` (текст, необяз., max_length=1000) — Ссылки на скриншоты, видео | `can_blacklist`                                            | Внести человека в чёрный список                    |
| `/чс изменить`  | `запись` (целое, autocomplete) — Номер записи ЧС                                                                                                                                                                                                                                                           | `can_blacklist`                                            | Изменить запись чёрного списка                     |
| `/чс вынести`   | `запись` (целое, autocomplete) — Номер записи ЧС<br>`причина` (текст, необяз., max_length=500) — Почему выносим                                                                                                                                                                                            | `can_blacklist`                                            | Вынести человека из чёрного списка                 |
| `/чс проверить` | `статик` (текст, необяз., max_length=64)<br>`discord-id` (текст, необяз.) — Discord ID или упоминание                                                                                                                                                                                                      | `can_view` = `can_blacklist` или `can_handle_applications` | Найти человека в ЧС (без параметров — весь список) |

**Компоненты (`custom_id`)**

Эфемерные панели и поля форм: `discord_id`, `evidence`, `reason`, `static`

Модалки: `EditEntryModal`

**Слушатели событий**

- `on_member_join` (`cogs/blacklist.py`)

Раздел `/настройки`: «Чёрный список»

**Ключи настроек**: `blacklist_channel_id`, `blacklist_message_ids`, `blacklist_notify_channel_id`, `blacklist_ping`, `blacklist_show_reason`, `management_alert_channel_id`, `management_role_ids`, `recruiter_role_ids`

**Таблицы**: `blacklist`, `settings`

**Логи** (категория/действие): `blacklist/blacklist_added`, `blacklist/blacklist_edited`, `blacklist/blacklist_hit`, `blacklist/blacklist_removed`, `errors/alert_failed`

**Особенности**

- Номера записей в списке идут подряд (не id из базы).
- Autocomplete номера записи.

## 16. suggestions — предложения

Код: `apps/bot-shelby/src/modules/suggestions.ts`. Старый бот: `cogs/suggestions.py`, `utils/suggestions.py`

Кнопка «Предложить» → форма → сообщение в канале предложений с тегом семейной роли, анонимным голосованием 👍/👎 (видно только количество) и решением руководства. Не больше 3 открытых предложений на человека.

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `suggest:accept:{sid}`
- `suggest:decide:{action}:{suggestion_id}`
- `suggest:down:{sid}`
- `suggest:form`
- `suggest:new`
- `suggest:reject:{sid}`
- `suggest:up:{sid}`

Эфемерные панели и поля форм: `comment`, `text`, `title`

**Слушатели событий**

- `on_button_click` (`cogs/suggestions.py`)
- `on_modal_submit` (`cogs/suggestions.py`)

Раздел `/настройки`: «Предложения»

**Ключи настроек**: `family_role_id`, `suggestions_channel_id`

**Таблицы**: `settings`, `suggestion_votes`, `suggestions`

**Логи** (категория/действие): `errors/view_error`, `suggestions/suggestion_created`, `suggestions/suggestion_decided`

## 17. reactionroles — роли за реакцию

Код: `apps/bot-shelby/src/modules/reactionroles.ts`. Старый бот: `cogs/reactionroles.py`

Панели в режиме «Кнопки» (`rr:<панель>:<роль>`, повторное нажатие снимает роль) или «Реакции». Публикация в канал, форум (новой публикацией) или в публикацию форума.

**Команды**

| Команда            | Параметры | Права          | Описание                              |
| ------------------ | --------- | -------------- | ------------------------------------- |
| `/роли-за-реакцию` | —         | `can_moderate` | Панели, где участники сами берут роли |

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `rr:{panel['id']}:{item['role_id']}`

Эфемерные панели и поля форм: `description`, `emoji`, `label`, `title`

Модалки: `PanelTextModal`, `ItemModal`

**Слушатели событий**

- `on_button_click` (`cogs/reactionroles.py`)
- `on_raw_reaction_add` (`cogs/reactionroles.py`)
- `on_raw_reaction_remove` (`cogs/reactionroles.py`)

**Таблицы**: `reaction_role_items`, `reaction_role_panels`

**Логи** (категория/действие): `errors/rr_role_error`, `roles/rr_panel_created`, `roles/rr_panel_deleted`, `roles/rr_panel_published`

## 18. tempvoice — временные голосовые каналы

Код: `apps/bot-shelby/src/modules/tempvoice.ts`. Старый бот: `cogs/tempvoice.py`

Заход в канал-создатель → личный канал и панель управления в его чате. Пустой канал удаляется; после перезапуска удалённые и опустевшие каналы чистятся (`on_ready`).

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `tv_claim`
- `tv_hide`
- `tv_kick`
- `tv_limit`
- `tv_lock`
- `tv_permit`
- `tv_rename`
- `tv_transfer`

Эфемерные панели и поля форм: `limit`, `name`

Модалки: `RenameModal`, `LimitModal`

**Слушатели событий**

- `on_ready` (`cogs/tempvoice.py`)
- `on_guild_channel_delete` (`cogs/tempvoice.py`)
- `on_voice_state_update` (`cogs/tempvoice.py`)

Раздел `/настройки`: «Временные каналы»

**Ключи настроек**: `temp_voice_category_id`, `temp_voice_creator_id`, `temp_voice_limit`, `temp_voice_name`

**Таблицы**: `settings`, `temp_voice_channels`

**Логи** (категория/действие): `errors/temp_voice_error`, `voice/temp_voice_changed`, `voice/temp_voice_created`, `voice/temp_voice_deleted`

**Особенности**

- Панель — persistent view с фиксированными `custom_id` (`tv_*`): кнопки уже висят в чатах каналов.
- Пустое название по умолчанию — `config.DEFAULT_TEMP_VOICE_NAME` = «🔊 {user}».

## 19. games — анонсы игр

Код: `apps/bot-shelby/src/modules/games.ts`. Старый бот: `cogs/games.py`, `utils/gametime.py`

`/игра` публикует анонс с кнопкой «Участвую», в назначенное время бот тегает записавшихся и автора. «Завершить игру» (организатор или руководство) — пост удаляется через 3 минуты вместе с сообщениями «начинается!» (`notice_ids`). Каталог игр и канал анонсов — `/игры`.

**Команды**

| Команда | Параметры                                                                                                                                                                                        | Права                       | Описание                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------- |
| `/игра` | `игра` (текст, autocomplete) — Какая игра<br>`время` (текст) — Время начала по Москве: 17:00 или 18.11 17:00<br>`дополнительно` (текст, необяз., max_length=1000) — Ссылки на паки, моды и т. п. | все (+ «Доступ к командам») | Анонс игры: панель с записью и тег участников в назначенное время |
| `/игры` | —                                                                                                                                                                                                | `can_moderate`              | Настройки игр для /игра: название, картинка, роль, канал          |

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `game:cancel:{eid}`
- `game:finish:{eid}`
- `game:join:{eid}`

Эфемерные панели и поля форм: `image`, `name`

Модалки: `GameModal`

**Слушатели событий**

- `on_button_click` (`cogs/games.py`)

**Планировщики**

- `scheduler`: `tasks.loop(seconds=20)` (`cogs/games.py`)

**Таблицы**: `game_events`, `game_participants`, `games`

**Логи** (категория/действие): `errors/event_error`, `errors/view_error`, `games/game_announced`, `games/game_cancelled`, `games/game_finished`, `games/game_post_deleted`, `games/game_settings`

**Особенности**

- Время «17:00» или «18.11 17:00» по Москве (`parse_start`).
- Если бот был выключен дольше 3 часов (`LATE_LIMIT`), старый анонс закрывается без тега.
- Планировщик каждые 20 секунд; удаление поста переживает перезапуск.

## 20. birthdays — дни рождения

Код: `apps/bot-shelby/src/modules/birthdays.ts`. Старый бот: `cogs/birthdays.py`, `utils/birthdays.py`

Раз в минуту: если задан канал, наступило время по Москве и сегодня ещё не поздравляли (`BIRTHDAY_LAST_DATE`) — поздравить. Если бот был выключен, поздравит после запуска в тот же день.

**Планировщики**

- `scheduler`: `tasks.loop(minutes=1)` (`cogs/birthdays.py`)

Раздел `/настройки`: «Дни рождения»

**Ключи настроек**: `birthday_channel_id`, `birthday_last_date`, `birthday_text`, `birthday_time`

**Таблицы**: `settings`, `users`

**Логи** (категория/действие): `errors/birthday_error`, `errors/event_error`, `members/birthday_greeted`

**Особенности**

- Дата «YYYY-MM-DD» или «--MM-DD» без года; 29 февраля в невисокосный год.
- В новом боте вместо проверки раз в минуту — таймер на ближайшее время поздравления. Смена канала, времени или текста в /настройки сразу проверяет и ставит таймер заново (`rescheduleBirthdays`), чтобы, как в старом боте, изменения подхватывались в тот же день.

## 21. tasks — задачи

Код: `apps/bot-shelby/src/modules/tasks.ts`. Старый бот: `cogs/tasks.py`, `utils/tasks.py`

Панель «Отправить задачу» (руководство и старший состав, `can_create_tasks`) → форма → выбор исполнителя (несколько ролей или человек) → публикация в форуме задач с тегом P1/P2/P3. «Взять в работу» (только один, условный UPDATE), «Завершить», «Удалить» с подтверждением; `/задача-удалить`; `/stats` за 30 дней.

**Команды**

| Команда           | Параметры                                                              | Права           | Описание                                     |
| ----------------- | ---------------------------------------------------------------------- | --------------- | -------------------------------------------- |
| `/задача-удалить` | `номер` (целое, gt=0) — Номер задачи: в подвале публикации «Задача #…» | `is_management` | Удалить задачу вместе с публикацией в форуме |
| `/stats`          | —                                                                      | `is_management` | Статистика задач за 30 дней по исполнителям  |

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `task:delete-no:{task_id}`
- `task:delete-ok:{task_id}`
- `task:delete:{tid}`
- `task:done:{tid}`
- `task:form`
- `task:new`
- `task:take:{tid}`

Эфемерные панели и поля форм: `description`, `priority`, `title`

**Слушатели событий**

- `on_ready` (`cogs/tasks.py`)
- `on_button_click` (`cogs/tasks.py`)
- `on_modal_submit` (`cogs/tasks.py`)
- `on_raw_thread_delete` (`cogs/tasks.py`)

Раздел `/настройки`: «Задачи»

**Ключи настроек**: `tasks_forum_id`, `task_assignee_role_ids`, `task_assignee_user_ids`

**Таблицы**: `settings`, `tasks`

**Логи** (категория/действие): `errors/event_error`, `errors/view_error`, `tasks/setting_changed`, `tasks/task_completed`, `tasks/task_created`, `tasks/task_deleted`, `tasks/task_taken`

**Особенности**

- Теги P1/P2/P3, «В работе», «Выполнено» создаются при старте, если их нет.
- Публикацию удалили руками → задача удаляется из базы (`on_raw_thread_delete`).

## 22. bphelp — помощь с заданиями БП

Код: `apps/bot-shelby/src/modules/bphelp.ts`. Старый бот: `cogs/bphelp.py`, `utils/bphelp.py`

Закреплённая публикация «🆘 Нужна помощь с БП» в форуме → форма из одного поля «С чем помочь» → публикация с тегом «Открыто» и упоминанием семейной роли. «🙋 Иду помогать» — бот пишет в ветке, кто идёт, и отмечает автора. «✅ Закрыто» — автор или руководство. Каждый день в 07:00 МСК удаляются все заявки (публикации бота «🆘 …», кроме панели).

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `bphelp:close:{row['id']}`
- `bphelp:go:{row['id']}`
- `bphelp:new`

Эфемерные панели и поля форм: `title`

**Слушатели событий**

- `on_button_click` (`cogs/bphelp.py`)
- `on_modal_submit` (`cogs/bphelp.py`)
- `on_raw_thread_delete` (`cogs/bphelp.py`)

**Планировщики**

- `scheduler`: `tasks.loop(minutes=1)` (`cogs/bphelp.py`)

Раздел `/настройки`: «Помощь с БП»

**Ключи настроек**: `bp_help_forum_id`, `bp_help_last_reset`, `bp_help_panel_id`

**Таблицы**: `bp_help_tickets`, `settings`

**Логи** (категория/действие): `bphelp/bp_ticket_closed`, `bphelp/bp_ticket_created`, `bphelp/bp_ticket_helper`, `bphelp/bp_tickets_reset`, `errors/event_error`, `errors/view_error`

**Особенности**

- Модуль появился 2026-12-02, после первой версии плана.
- С `134a4c0` форма из одного поля, без скриншота; `description` в базе бывает только у старых заявок (эмбед показывает его, как раньше).
- С `564a976` сброс в 07:00 МСК, а не в полночь. Метка `bp_help_last_reset` — момент сброса целиком (`2026-12-03T07:00:00+03:00`), старая метка-дата первому сбросу в 07:00 не мешает.
- Если бот был выключен в момент сброса, сброс выполняется сразу после запуска.

## 22a. transport — транспорт семьи

Код: `apps/bot-shelby/src/modules/transport.ts`. Старый бот: `cogs/transport.py`, `utils/transport.py`, `database/transport.py`, миграция `0013_transport`

Живое сообщение в канале со списком машин: 🟢 свободна / 🔴 занята кем и до скольки / ⚫ на ремонте. «🚗 Забронировать» → машина → срок 30 мин–3 ч; «🔓 Освободить» (своё; руководство — любое); «⏱ Продлить» (не дальше 3 ч от «сейчас»). Брать может семья (`family_role_id`) и руководство, у машины можно ограничить роли; лимит броней на человека — `transport_limit` (по умолчанию 1). Планировщик снимает истёкшие брони и за 5 мин напоминает в ЛС (кнопки «+30 мин», «+1 ч», «Освободить»); уход с сервера снимает брони. Каталог, канал и лимит — /настройки → «Транспорт».

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщении в канале и в ЛС). Менять нельзя:

- `vehicle:book`
- `vehicle:release`
- `vehicle:extend`
- `vehicle:pick` (выбор машины) → `vehicle:take:{vehicle_id}:{minutes}`
- `vehicle:freepick` (выбор брони для освобождения)
- `vehicle:extpick` (выбор брони для продления) → `vehicle:ext:{booking_id}:{minutes}`
- `vehicle:rel:{booking_id}` (в ЛС-напоминании)

**Слушатели событий**

- `on_button_click` (`cogs/transport.py`)
- `on_dropdown` (`cogs/transport.py`)
- `on_member_remove` (`cogs/transport.py`)

**Планировщики**

- `scheduler`: `tasks.loop(minutes=1)` (`cogs/transport.py`): истечение и напоминания

Раздел `/настройки`: «Транспорт»

**Ключи настроек**: `transport_channel_id`, `transport_message_id`, `transport_limit`, `family_role_id`

**Таблицы**: `vehicles`, `vehicle_bookings`, `settings`

**Логи** (категория/действие): `transport/vehicle_booked`, `transport/vehicle_released`, `transport/vehicle_extended`, `transport/vehicle_expired`, `transport/vehicle_added`, `transport/vehicle_updated`, `transport/vehicle_deleted`, `errors/transport_panel`, `errors/event_error`, `errors/view_error`

**Особенности**

- Модуль появился 2026-12-03 (`1d6c24e`).
- Машина захватывается условным UPDATE (`booking_id = 0`, пока брони нет) в одной транзакции с созданием брони: из одновременных броней проходит одна.
- Удалённая машина (`status = DELETED`) пропадает из каталога, история броней остаётся.

## 23. changerequests — смена ника и фракции

Код: `apps/bot-shelby/src/modules/changerequests.ts`. Старый бот: `cogs/changerequests.py`, `utils/changerequests.py`

Панель «Сменить ник» / «Сменить фракцию» → форма → заявка в канале руководства с тегом ролей руководства, кнопки «Одобрить» / «Отказать». При одобрении — дело, ник или роль фракции, результат в ЛС. Одна заявка каждого вида за раз.

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `change:approve:{rid}`
- `change:faction`
- `change:faction-form:{faction}`
- `change:faction-pick`
- `change:nick`
- `change:nick-form`
- `change:reject-form:{request_id}`
- `change:reject:{rid}`

Эфемерные панели и поля форм: `comment`, `nick`, `reason`

**Слушатели событий**

- `on_button_click` (`cogs/changerequests.py`)
- `on_dropdown` (`cogs/changerequests.py`)
- `on_modal_submit` (`cogs/changerequests.py`)

Раздел `/настройки`: «Смена ника и фракции»

**Ключи настроек**: `change_requests_channel_id`, `management_role_ids`

**Таблицы**: `case_history`, `change_requests`, `settings`, `users`

**Логи** (категория/действие): `cases/change_request_created`, `cases/change_request_dm_failed`, `errors/view_error`

**Особенности**

- Фракция «Не состою» снимает роль фракции.

## 24. departures — уход и возвращение

Код: `apps/bot-shelby/src/modules/departures.ts`. Старый бот: `cogs/departures.py`

Уход: статус «Ушёл», запись в истории, убрать из исполнителей задач, сводка руководству (сколько был, баллы, выговоры, кто кикнул или забанил по журналу аудита, незавершённые задачи). Возвращение человека с делом — справка руководству.

**Слушатели событий**

- `on_member_remove` (`cogs/departures.py`)
- `on_member_join` (`cogs/departures.py`)

**Ключи настроек**: `family_role_id`, `management_alert_channel_id`, `task_assignee_user_ids`

**Таблицы**: `case_history`, `case_notes`, `settings`, `tasks`, `users`, `warnings`

**Логи** (категория/действие): `errors/alert_failed`, `errors/warnings_list_error`, `moderation/warnings_hidden_departed`

## 25. roster — состав семьи

Код: `apps/bot-shelby/src/modules/roster.ts`. Старый бот: `cogs/roster.py`, `utils/roster.py`

Состав по рангам Leader → Fresh Faces в канале; Chief Recruits — человек из `CHIEF_RECRUITER`. Обновляется сам при смене ролей, ника или уходе с задержкой 10 секунд (`DEBOUNCE`); длинный состав — в нескольких сообщениях.

**Слушатели событий**

- `on_ready` (`cogs/roster.py`)
- `on_member_update` (`cogs/roster.py`)
- `on_member_remove` (`cogs/roster.py`)

Раздел `/настройки`: «Состав»

**Ключи настроек**: `roster_roles`, `roster_channel_id`, `roster_message_ids`

**Таблицы**: `settings`

**Логи** (категория/действие): `errors/roster_refresh`

## 26. verification — заявки в семью

Код: `apps/bot-shelby/src/modules/verification.ts`. Старый бот: `cogs/verification/__init__.py`, `cogs/verification/views.py`, `cogs/verification/workflow.py`, `utils/welcome.py`, `utils/verify_cooldown.py`, `utils/application_threads.py`, `utils/recruit_stats.py`, `utils/factions.py`

Панель заявок, анкета в два шага, ветка заявки, «Взять в работу», принять (семейная роль + доп. роли на выбор рекрутёра), отказать. Отказ не кикает: остаются только автороли, новая заявка после КД (`VERIFY_COOLDOWN`). Приветствие в ЛС при входе. `/rct_stats` — статистика рекрутёров (рекрутёр видит только свою).

**Команды**

| Команда               | Параметры                                                                                                                                                                                                                                                                                                                                                                                  | Права                                                                      | Описание                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `/панель-заявок`      | —                                                                                                                                                                                                                                                                                                                                                                                          | `can_handle_applications`                                                  | Выложить панель подачи заявки                                    |
| `/заявка-перехватить` | `заявка` (текст, autocomplete) — Открытая заявка                                                                                                                                                                                                                                                                                                                                           | `can_take_over_applications`                                               | Перехватить заявку на верификацию, даже если тебя нет в её ветке |
| `/rct_stats`          | `рекрутёр` (участник, необяз.) — Чья статистика (по умолчанию: руководству — все, рекрутёру — своя)<br>`период` (текст, по умолч. 'all', варианты: Всё время=all, 7 дней=7, 30 дней=30, 90 дней=90) — За какой срок<br>`с` (текст, необяз., max_length=10) — С даты ДД.ММ.ГГГГ (важнее периода)<br>`по` (текст, необяз., max_length=10) — По дату ДД.ММ.ГГГГ включительно (важнее периода) | `can_handle_applications`; рекрутёр видит только свою, руководство — любую | Статистика рекрутёров: принятые, отказы и причины отказов        |

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `med_accept`
- `med_application_first`
- `med_application_second`
- `med_claim`
- `med_continue_application`
- `med_reject`
- `med_reject_modal`
- `med_verify_panel`

Эфемерные панели и поля форм: `birthday`, `in_game_nick`, `real_name`, `reject_reason`, `source`, `static`

Модалки: `FirstApplicationModal`, `SecondApplicationModal`, `RejectModal`

**Слушатели событий**

- `on_member_join` (`cogs/verification/__init__.py`)
- `on_raw_thread_member_remove` (`cogs/verification/__init__.py`)
- `on_member_remove` (`cogs/verification/__init__.py`)

Раздел `/настройки`: «Каналы», «Семейные роли», «Руководство и рекрутёры», «Фракции»

**Ключи настроек**: `autorole_ids`, `faction_roles`, `family_extra_role_ids`, `family_role_id`, `recruiter_role_ids`, `verify_channel_id`, `verify_cooldown_minutes`, `welcome_channel_id`, `welcome_dm_enabled`, `welcome_dm_text`

**Таблицы**: `applications`, `blacklist`, `case_history`, `settings`, `users`

**Логи** (категория/действие): `errors/applicant_access_error`, `errors/autoroles_error`, `errors/chief_readd_failed`, `errors/faction_role_error`, `errors/thread_close_error`, `members/welcome_dm_failed`, `members/welcome_dm_sent`, `roles/faction_role_given`, `threads/recruiters_removed`, `verification/application_accepted`, `verification/application_cancelled`, `verification/application_created`, `verification/application_rejected`

**Особенности**

- Chief рекрутёров (`CHIEF_RECRUITER`) добавляется во все ветки заявок, остаётся после «Взять в работу» и может перехватить заявку. Если его убрали из ветки, бот возвращает его (`on_raw_thread_member_remove`), кроме заявок, которые ведёт руководство (`claimed_by_management`).
- `/заявка-перехватить` — Chief и руководство; бот возвращает в ветку и берёт заявку. Заявку руководства Chief перехватить не может.
- Эмбед заявки показывает итог: статус, кто принял или отказал, причина.
- Человека из ЧС принять нельзя.
- Ушёл участник → его открытые заявки закрываются (`on_member_remove`).
- Persistent view регистрируются в `setup()`: `VerificationPanelView`, `ContinueApplicationView`, `ThreadActionsView`.

## 27. backup — бэкап базы

Код: `apps/bot-shelby/src/modules/backup.ts`. Старый бот: `cogs/backup.py`, `utils/backup.py`, `utils/storage.py`

Раз в 10 минут: после 05:00 МСК, если сегодня планового бэкапа не было, — снимок базы в файл SQLite, gzip, загрузка в `backups/` бакета, ротация `BACKUP_KEEP`. Дата отмечается до попытки. `/бэкап` — список и «Сделать сейчас», руководство; ссылки на скачивание — только владельцу бота (с 2026-12-11: в снимке данные сайта EMS).

**Команды**

| Команда  | Параметры | Права           | Описание                                              |
| -------- | --------- | --------------- | ----------------------------------------------------- |
| `/бэкап` | —         | `is_management` | Бэкапы базы в бакете: список, скачать, сделать сейчас |

**Планировщики**

- `scheduler`: `tasks.loop(minutes=10)` (`cogs/backup.py`)

**Ключи настроек**: `backup_last_date`, `backup_status`

**Таблицы**: `settings`

**Логи** (категория/действие): `backups/backup_created`, `errors/backup_error`

**Особенности**

- Снимок (`apps/bot-shelby/src/shared/backup.ts`) — все таблицы `schema.ts` (схема снимка строится из неё, `@shelby/db` `SNAPSHOT_TABLES`) и служебная таблица `_backup`: формат, ревизия схемы (миграция Drizzle), время. Читается одной транзакцией с согласованным снимком.
- Старые снимки (формат 1: от старого бота и до 2026-12-03) — те же таблицы и колонки плюс `alembic_version`.
- Восстановление — `pnpm bot:restore` (оба формата), см. `docs/deploy.md`, «Бэкап и восстановление».
- Без бакета бэкап выключен.
- В `/бэкап` до 10 последних копий, но не больше, чем влезает в описание эмбеда (4096 символов): подписанная ссылка — несколько сотен символов, остальные копии — строкой «…ещё N».

## 28. contracts — контракты

Код: `apps/bot-shelby/src/modules/contracts.ts`. Старый бот: `cogs/contracts/__init__.py`, `cogs/contracts/domain.py`, `cogs/contracts/hub.py`, `cogs/contracts/notifier.py`, `cogs/contracts/panel.py`, `cogs/contracts/prefs.py`, `utils/payout_file.py`

Панель подачи: категория → опция → форма (статик, количество, скриншот файлом или ссылкой) → отчёт в канал с тегом ответственных ролей и кнопками ✅/❌. Выплаты в `/контракты управление` сворачивают одобренные отчёты в файл. Решение по отчёту видно в канале только цветом и статусом эмбеда (зелёный — одобрен, красный — отклонён); автору бот пишет в ЛС. Личные настройки уведомлений (в ЛС или не присылать, о чём) — кнопка «🔔 Уведомления»; прежний способ «тегом в канале» читается как ЛС.

**Команды**

| Команда                 | Параметры                                                                                                                                                                                                                                                                                                                                                               | Права                                                                            | Описание                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `/контракты управление` | —                                                                                                                                                                                                                                                                                                                                                                       | ответственные роли контрактов (`domain.is_staff`), Administrator / Manage Server | Панель: каталог, выплаты, панели подачи, очистка и настройки |
| `/контракты статистика` | `участник` (участник, необяз.) — По умолчанию — ты<br>`период` (текст, необяз., варианты: За сутки=day, За неделю=week, За 30 дней=month, За всё время=all) — Период<br>`с` (текст, необяз., max_length=10) — С даты (ДД.ММ.ГГГГ)<br>`по` (текст, необяз., max_length=10) — По дату включительно (ДД.ММ.ГГГГ)<br>`категория` (целое, необяз., autocomplete) — Категория | своя — все; чужая — ответственные (`domain.is_staff`)                            | Статистика по одобренным отчётам                             |
| `/контракты топ`        | `период` (текст, необяз., варианты: За сутки=day, За неделю=week, За 30 дней=month, За всё время=all) — Период<br>`с` (текст, необяз., max_length=10) — С даты (ДД.ММ.ГГГГ)<br>`по` (текст, необяз., max_length=10) — По дату включительно (ДД.ММ.ГГГГ)<br>`категория` (целое, необяз., autocomplete) — Категория                                                       | ответственные (`domain.is_staff`)                                                | Топ участников по одобренным отчётам                         |

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `contract-approve:{report_id}`
- `contract-category:{c['id']}`
- `contract-image:{report_id}`
- `contract-notify`
- `contract-option:{category_id}`
- `contract-reject:{report_id}`
- `contract-submit:{option_id}`

Эфемерные панели и поля форм: `active`, `alt_factor`, `alt_label`, `alt_quantity`, `bounds`, `channel`, `contract-cfg:back`, `contract-cfg:bools`, `contract-cfg:group`, `contract-cfg:page`, `contract-cfg:pick-role`, `contract-cfg:report_channel_id`, `contract-cfg:roles`, `contract-cfg:scope`, `contract-cfg:toggle:{self.picked_role}:{flag}`, `emoji`, `flags`, `link`, `name`, `position`, `price`, `pricing`, `quantity`, `reason`, `screenshot`, `static`, `unit`

Модалки: `CategoryModal`, `OptionModal`, `OptionExtraModal`, `SettingsModal`

**Слушатели событий**

- `on_button_click` (`cogs/contracts/__init__.py`)
- `on_dropdown` (`cogs/contracts/__init__.py`)
- `on_modal_submit` (`cogs/contracts/__init__.py`)

**Ключи настроек**: `contracts`, `punishments`

**Таблицы**: `contract_categories`, `contract_notify_prefs`, `contract_options`, `contract_panels`, `contract_payouts`, `contract_reports`, `contract_role_bindings`, `points_history`, `settings`, `users`

**Логи** (категория/действие): `errors/contract_storage_error`, `errors/view_error`

**Особенности**

- `domain.py` (без disnake) переносится в `packages/core`: его потом использует сайт (`ctx.source`: "discord" / "web").
- Все настройки контрактов — один JSON под ключом `contracts` (схема, дефолты и проверки — `SPECS` в `domain.py`). Права — роли из `contract_role_bindings` и Discord-права Administrator / Manage Server, а не роли руководства.
- Скриншоты в бакете: подписанные ссылки на 7 дней обновляются при каждой правке сообщения отчёта; «📸 Скриншот» выдаёт свежую. Без бакета файл прикладывается к сообщению.
- Ошибки домена — `ContractError` с кодом и текстом; `cog_slash_command_error` возвращает `True` после обработки.
- Форма отчёта использует FileUpload в модалке, как bphelp.

## 29. panels — обновление всех панелей

Код: `apps/bot-shelby/src/modules/panels.ts`, `apps/bot-shelby/src/shared/panels.ts`, `apps/bot-shelby/src/shared/panelLocations.ts`. Новый модуль, в старом боте его не было.

`/панели-обновить` правит на месте все панели бота там, где они выложены, и показывает отчёт по каждой (✅ обновлена, ⚪ не настроена, ❌ ошибка). Новых сообщений не шлёт (кроме правил, если число их сообщений изменилось), старые кнопки продолжают работать.

**Команды**

| Команда            | Параметры | Права           | Описание                                       |
| ------------------ | --------- | --------------- | ---------------------------------------------- |
| `/панели-обновить` | —         | `is_management` | Обновить все панели бота там, где они выложены |

**Ключи настроек**: `panel_messages` (пишет только бот); читает ключи мест остальных панелей

**Таблицы**: `settings`

**Логи** (категория/действие): `settings/panels_refreshed`, `errors/event_error`

**Особенности**

- Панели со своим ключом места правятся по нему: транспорт (`transport_message_id`), состав, выговоры, ЧС, помощь с БП (первое сообщение ветки `bp_help_panel_id`), панели контрактов (таблица `contract_panels`), роли за реакцию (их таблица).
- Панели без ключа места (заявки в семью, предложения, панель дел, смена ника и фракции, задачи, повышение) и правила запоминаются в `panel_messages` при публикации (`rememberPanel`).
- Панели, выложенные до этой команды, находятся поиском: если какой-то вид кнопочной панели не запомнен, бот просматривает последние 50 сообщений в текстовых каналах и активных ветках сервера и узнаёт свои панели по `custom_id` кнопок; найденное запоминается.
- Правила поиском не находятся (у них нет кнопок): их нужно один раз заново выложить через `/панель-правил`.
- Удалённая панель забывается. Ошибка одной панели не останавливает остальные. Один прогон за раз.

## 30. promotions — повышение после смены фамилии

Код: `apps/bot-shelby/src/modules/promotions.ts`, `apps/bot-shelby/src/shared/promotions.ts`. Новый модуль, в старом боте его не было.

Для тех, кого приняли на 1 ранг до смены фамилии. Панель «Подать на повышение» → форма: новый ник в игре и скриншот УДО или паспорта (одна картинка, обязательно). Заявка приходит в канал «Запрос на повышение» с тегом Chief рекрутёров и ролей руководства, кнопки «Одобрить» / «Отказать». Одна заявка за раз; после отказа можно подать снова.

**Компоненты (`custom_id`)**

Обрабатываются по `custom_id` и после перезапуска (кнопки на сообщениях в каналах и их формы). Менять нельзя:

- `promo:apply`
- `promo:form`
- `promo:approve:{id}`
- `promo:reject:{id}`
- `promo:reject-form:{id}`

Эфемерный шаг одобрения (не постоянный, 5 минут): `promo-approve:roles`, `promo-approve:confirm`, `promo-approve:cancel`. Поля форм: `nick`, `screenshot`, `comment`

Раздел `/настройки`: «Повышение» (роль 1 ранга, канал запросов, публикация панели); роли на выбор — «Семейные роли» → «Доп. роли при принятии»

**Ключи настроек**: `promotion_rank1_role_id`, `promotion_requests_channel_id`, `family_extra_role_ids`, `management_role_ids`, `chief_recruiter_id`

**Таблицы**: `promotion_requests`, `case_history`, `users`, `nickname_history`

**Логи** (категория/действие): `verification/promotion_request_created`, `verification/promotion_request_approved`, `verification/promotion_request_rejected`, `verification/promotion_dm_failed`, `errors/promotion_roles_error`, `errors/view_error`

**Особенности**

- Подать заявку может только человек с ролью 1 ранга (`promotion_rank1_role_id`).
- Решают руководство, Chief рекрутёров и рекрутёры (`can_handle_applications`).
- Одобрение: выбрать одну или несколько ролей из «Доп. ролей при принятии» и нажать «Повысить». Бот выдаёт их, снимает остальные доп. роли и роль 1 ранга, пишет новый ник в игре в дело (`nick_changed`, если изменился, и `promoted` в истории дела) и ставит ник на сервере «Ник | Имя». Заявителю — ЛС с выданными ролями.
- Отказ — с обязательной причиной, она уходит заявителю в ЛС.
- Скриншот бот скачивает из формы и прикладывает к сообщению заявки (`attachment://screenshot.<ext>`): ссылка на файл формы живёт недолго.
- Канал запросов может быть форумом: каждая заявка станет публикацией.

## 31. site — связь с сайтом

Код: `apps/bot-shelby/src/modules/site.ts`. Новый модуль (этап 13 сайта), в старом боте его не было. Команд и кнопок нет.

1. **Кэш сервера семьи для сайта**: участники (без ботов) с ролями, роли (`assignable` — бот может выдать: не от интеграции и ниже его высшей роли) и каналы (текстовые, объявлений, форумы). События Discord пишутся сразу, полная сверка — при старте и раз в 30 минут. По кэшу сайт решает, кто в семье и в руководстве, и предлагает роли и каналы в настройках бота (`/famq/bot`).
2. **Задания сайта** (`family_bot_jobs`), раз в 5 секунд: руководство поменяло настройки на сайте — бот пишет каждое изменение в лог `settings/setting_changed` с пометкой «(на сайте)» и делает то же, что после `/настройки`: обновляет состав (`refreshRoster`), список ЧС (`refreshBlacklist`), таймер поздравлений (`rescheduleBirthdays`), добавляет Chief рекрутёров в открытые заявки (`addChiefToOpenApplications`). Предупреждения (например, нет прав в канале) — отдельной строкой в тот же лог. Ошибка — повтор, после 3 неудач задание `failed`, ошибка — в `errors/site_job_error`; на сайте видно «не получилось».

**Слушатели событий**: `on_member_join`, `on_member_update`, `on_member_remove`, `on_user_update`, `on_guild_role_create`, `on_guild_role_update`, `on_guild_role_delete`, `on_guild_channel_create`, `on_guild_channel_update`, `on_guild_channel_delete`

**Планировщики**: `site_sync` (`Site`), каждые 5 секунд; ошибки не останавливают цикл

**Ключи настроек**: пишет сайт — разделы «Каналы», «Семейные роли», «Руководство и рекрутёры», «Автороли», «Новости и ЛС», «Чёрный список», «Предложения», «Смена ника и фракции», «Повышение», «Состав», «Дни рождения» (`FAMILY_SETTINGS`, `@shelby/core/site`)

**Таблицы**: `family_members`, `family_member_roles`, `family_roles`, `family_channels`, `family_bot_jobs` (не в снимке бэкапа: кэш бот заполнит сам, задания — транзитные)

**Логи** (категория/действие): `settings/setting_changed`, `errors/site_job_error`

## Общий код

Не модули, а основа, на которой они стоят (`apps/bot-shelby/src/framework`, `@shelby/core`, `@shelby/discord`, `@shelby/db`; в старом боте — `utils/permissions.py`, `utils/ui.py`, `utils/params.py`, `utils/embeds.py`, `utils/channels.py`, `utils/validators.py`, `utils/keys.py`, `utils/storage.py`).

Все ключи таблицы `settings` (`@shelby/core`, сгенерированы из `utils/keys.py` старого бота):

| Константа                          | Ключ                                                           |
| ---------------------------------- | -------------------------------------------------------------- |
| `Setting.VERIFY_CHANNEL`           | `verify_channel_id`                                            |
| `Setting.WELCOME_CHANNEL`          | `welcome_channel_id`                                           |
| `Setting.MANAGEMENT_ALERT_CHANNEL` | `management_alert_channel_id`                                  |
| `Setting.NEWS_CHANNEL`             | `news_channel_id`                                              |
| `Setting.FAMILY_ROLE`              | `family_role_id`                                               |
| `Setting.FAMILY_EXTRA_ROLES`       | `family_extra_role_ids`                                        |
| `Setting.MANAGEMENT_ROLES`         | `management_role_ids`                                          |
| `Setting.RECRUITER_ROLES`          | `recruiter_role_ids`                                           |
| `Setting.CHIEF_RECRUITER`          | `chief_recruiter_id`                                           |
| `Setting.AUTOROLES`                | `autorole_ids`                                                 |
| `Setting.FACTION_ROLES`            | `faction_roles`                                                |
| `Setting.VERIFY_COOLDOWN`          | `verify_cooldown_minutes`                                      |
| `Setting.WELCOME_DM_ENABLED`       | `welcome_dm_enabled`                                           |
| `Setting.WELCOME_DM_TEXT`          | `welcome_dm_text`                                              |
| `Setting.TEMP_VOICE_CREATOR`       | `temp_voice_creator_id`                                        |
| `Setting.TEMP_VOICE_CATEGORY`      | `temp_voice_category_id`                                       |
| `Setting.TEMP_VOICE_NAME`          | `temp_voice_name`                                              |
| `Setting.TEMP_VOICE_LIMIT`         | `temp_voice_limit`                                             |
| `Setting.RULES_MESSAGES`           | `rules_messages`                                               |
| `Setting.RULES_TEXT`               | `rules_text`                                                   |
| `Setting.CONTRACTS`                | `contracts`                                                    |
| `Setting.BLACKLIST_CHANNEL`        | `blacklist_channel_id`                                         |
| `Setting.BLACKLIST_MESSAGES`       | `blacklist_message_ids`                                        |
| `Setting.BLACKLIST_ROLES`          | `blacklist_role_ids`                                           |
| `Setting.BLACKLIST_NOTIFY_CHANNEL` | `blacklist_notify_channel_id`                                  |
| `Setting.BLACKLIST_PING`           | `blacklist_ping`                                               |
| `Setting.BLACKLIST_SHOW_REASON`    | `blacklist_show_reason`                                        |
| `Setting.SUGGESTIONS_CHANNEL`      | `suggestions_channel_id`                                       |
| `Setting.BIRTHDAY_CHANNEL`         | `birthday_channel_id`                                          |
| `Setting.BIRTHDAY_TEXT`            | `birthday_text`                                                |
| `Setting.BIRTHDAY_TIME`            | `birthday_time`                                                |
| `Setting.BIRTHDAY_LAST_DATE`       | `birthday_last_date`                                           |
| `Setting.TASKS_FORUM`              | `tasks_forum_id`                                               |
| `Setting.TASK_ASSIGNEE_ROLES`      | `task_assignee_role_ids`                                       |
| `Setting.TASK_ASSIGNEE_USERS`      | `task_assignee_user_ids`                                       |
| `Setting.BP_HELP_FORUM`            | `bp_help_forum_id`                                             |
| `Setting.BP_HELP_PANEL`            | `bp_help_panel_id`                                             |
| `Setting.BP_HELP_LAST_RESET`       | `bp_help_last_reset`                                           |
| `Setting.CHANGE_REQUESTS_CHANNEL`  | `change_requests_channel_id`                                   |
| `Setting.PUNISHMENTS`              | `punishments`                                                  |
| `Setting.LOW_POINTS_ROLES`         | `low_points_role_ids`                                          |
| `Setting.PUNISH_ALERT_CHANNEL`     | `punish_alert_channel_id`                                      |
| `Setting.WARNINGS_CHANNEL`         | `warnings_list_channel_id`                                     |
| `Setting.WARNINGS_MESSAGES`        | `warnings_list_message_ids`                                    |
| `Setting.ROSTER`                   | `roster_roles`                                                 |
| `Setting.ROSTER_CHANNEL`           | `roster_channel_id`                                            |
| `Setting.ROSTER_MESSAGES`          | `roster_message_ids`                                           |
| `Setting.WORD_FILTER`              | `word_filter`                                                  |
| `Setting.WORD_FILTER_EXEMPT_ROLES` | `word_filter_exempt_role_ids`                                  |
| `Setting.COMMAND_ACCESS`           | `command_access`                                               |
| `Setting.BACKUP_LAST_DATE`         | `backup_last_date`                                             |
| `Setting.BACKUP_STATUS`            | `backup_status`                                                |
| `Setting.PANEL_MESSAGES`           | `panel_messages` (новый, модуль panels)                        |
| `Setting.PROMOTION_CHANNEL`        | `promotion_requests_channel_id` (новый, модуль promotions)     |
| `Setting.PROMOTION_ROLE`           | `promotion_rank1_role_id` (новый, модуль promotions)           |
| `log_channel_key(категория)`       | `log_<категория>_channel_id`, общий — `log_default_channel_id` |
