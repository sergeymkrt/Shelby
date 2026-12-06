// Ключи таблицы settings. Сгенерированы из utils/keys.py старого бота (medicine-bot, коммит a109b1e):
// значения существующих ключей не менять — они уже лежат в базе. Новые ключи — в конце.

export const Setting = {
  // Каналы
  VERIFY_CHANNEL: "verify_channel_id",
  WELCOME_CHANNEL: "welcome_channel_id",
  MANAGEMENT_ALERT_CHANNEL: "management_alert_channel_id",
  NEWS_CHANNEL: "news_channel_id",
  // Роли
  FAMILY_ROLE: "family_role_id", // обязательная семейная роль: выдаётся каждому принятому
  FAMILY_EXTRA_ROLES: "family_extra_role_ids", // JSON-массив ID: доп. роли, рекрутёр выбирает при принятии
  MANAGEMENT_ROLES: "management_role_ids", // JSON-массив ID: руководство (модерация, дела, баллы, ЧС)
  RECRUITER_ROLES: "recruiter_role_ids", // JSON-массив ID
  HIGH_STAFF_ROLES: "high_staff_role_ids", // JSON-массив ID: старший состав (HS), без доп. прав, кроме задач
  CHIEF_RECRUITER: "chief_recruiter_id", // ID человека: Chief рекрутёров (во всех ветках заявок, может перехватить)
  AUTOROLES: "autorole_ids", // JSON-массив ID
  FACTION_ROLES: "faction_roles", // {"EMS": role_id, ...}
  // Верификация
  VERIFY_COOLDOWN: "verify_cooldown_minutes", // КД на новую заявку после отказа, минуты (0 — без КД)
  // Приветствие в ЛС
  WELCOME_DM_ENABLED: "welcome_dm_enabled",
  WELCOME_DM_TEXT: "welcome_dm_text",
  // Временные голосовые каналы
  TEMP_VOICE_CREATOR: "temp_voice_creator_id",
  TEMP_VOICE_CATEGORY: "temp_voice_category_id",
  TEMP_VOICE_NAME: "temp_voice_name",
  TEMP_VOICE_LIMIT: "temp_voice_limit",
  // Правила
  RULES_MESSAGES: "rules_messages", // список {"content", "embeds"}, см. utils/message_json.py
  RULES_TEXT: "rules_text", // устаревший текстовый формат, читается для совместимости
  // Контракты: все настройки одним JSON-объектом, схема и дефолты в cogs/contracts/domain.py
  CONTRACTS: "contracts",
  // Чёрный список (cogs/blacklist.py)
  BLACKLIST_CHANNEL: "blacklist_channel_id", // канал с актуальным списком
  BLACKLIST_MESSAGES: "blacklist_message_ids", // JSON-массив ID сообщений списка в этом канале
  BLACKLIST_ROLES: "blacklist_role_ids", // JSON-массив ID: кто, кроме руководства, ведёт ЧС
  BLACKLIST_NOTIFY_CHANNEL: "blacklist_notify_channel_id", // куда писать о входе человека из ЧС
  BLACKLIST_PING: "blacklist_ping", // тегать руководство и рекрутёров в уведомлении
  BLACKLIST_SHOW_REASON: "blacklist_show_reason", // показывать причину в публичном списке
  // Предложения (cogs/suggestions.py)
  SUGGESTIONS_CHANNEL: "suggestions_channel_id",
  // Дни рождения (cogs/birthdays.py, утилиты в utils/birthdays.py)
  BIRTHDAY_CHANNEL: "birthday_channel_id", // канал поздравлений; нет канала — поздравления выключены
  BIRTHDAY_TEXT: "birthday_text", // шаблон: {user}, {name}, {age}, {server}
  BIRTHDAY_TIME: "birthday_time", // «ЧЧ:ММ» по Москве
  BIRTHDAY_LAST_DATE: "birthday_last_date", // ISO-дата последней рассылки, чтобы не поздравить дважды
  // Задачи (cogs/tasks.py, общее в utils/tasks.py)
  TASKS_FORUM: "tasks_forum_id", // форум, где каждая задача — публикация
  TASK_ASSIGNEE_ROLES: "task_assignee_role_ids", // JSON-массив ID: роли, которым можно назначить задачу
  TASK_ASSIGNEE_USERS: "task_assignee_user_ids", // JSON-массив ID: люди, которым можно назначить задачу
  // Помощь с заданиями БП (cogs/bphelp.py, общее в utils/bphelp.py)
  BP_HELP_FORUM: "bp_help_forum_id", // форум, где каждая заявка — публикация
  BP_HELP_PANEL: "bp_help_panel_id", // ID закреплённой публикации с кнопкой: сброс в 07:00 её не трогает
  BP_HELP_LAST_RESET: "bp_help_last_reset", // ISO-время последнего сброса (07:00 МСК). Меняет только бот
  // Транспорт семьи (cogs/transport.py, общее в utils/transport.py)
  TRANSPORT_CHANNEL: "transport_channel_id", // канал с живым списком машин и кнопками брони
  TRANSPORT_MESSAGE: "transport_message_id", // ID этого сообщения: бот его обновляет
  TRANSPORT_LIMIT: "transport_limit", // сколько машин один человек может держать одновременно (0 — без лимита)
  // Заявки на смену ника и фракции (cogs/changerequests.py, панель — utils/changerequests.py)
  CHANGE_REQUESTS_CHANNEL: "change_requests_channel_id", // куда приходят заявки руководству
  // Наказания и баллы (utils/punishments.py, раздел /настройки → «Наказания и баллы»)
  PUNISHMENTS: "punishments", // {"start_points", "contract_points", "warn_points", "low_points", "warn_alert"}
  LOW_POINTS_ROLES: "low_points_role_ids", // JSON-массив ID: кого тегать, когда у человека мало баллов
  PUNISH_ALERT_CHANNEL: "punish_alert_channel_id", // куда писать о малом числе баллов; нет — канал руководства
  WARNINGS_CHANNEL: "warnings_list_channel_id", // канал с актуальным списком активных выговоров
  WARNINGS_MESSAGES: "warnings_list_message_ids", // JSON-массив ID сообщений этого списка
  // Состав семьи (cogs/roster.py, utils/roster.py, раздел /настройки → «Состав»)
  ROSTER: "roster_roles", // {"leader": role_id, ..., "chief_recruits": role_id}, ключи — utils.roster.ROLE_LABELS
  ROSTER_CHANNEL: "roster_channel_id", // канал с актуальным составом
  ROSTER_MESSAGES: "roster_message_ids", // JSON-массив ID сообщений состава в этом канале
  // Фильтр слов (cogs/wordfilter.py, utils/wordfilter.py, раздел /настройки → «Фильтр слов»)
  WORD_FILTER: "word_filter", // {"enabled", "words", "delete", "warn_dm", "timeout_minutes", "alert"}
  WORD_FILTER_EXEMPT_ROLES: "word_filter_exempt_role_ids", // JSON-массив ID: роли, которых фильтр не трогает
  // Доступ к командам по ролям (utils/permissions.py, раздел /настройки → «Доступ к командам»)
  COMMAND_ACCESS: "command_access", // {"баллы выдать": [role_id, ...], ...}
  // Бэкап БД в бакет (cogs/backup.py, utils/backup.py). Меняет только бот, не /настройки.
  BACKUP_LAST_DATE: "backup_last_date", // ISO-дата последнего планового бэкапа, чтобы не делать дважды
  BACKUP_STATUS: "backup_status", // {"at", "ok", "key", "size", "error", "last_ok_at"} — для /бот и /бэкап
  // ---- Новые ключи (после перехода со старого бота) ----
  // Где выложены панели без своего ключа места (/панели-обновить, shared/panels.ts). Меняет только бот.
  PANEL_MESSAGES: "panel_messages", // [{"kind", "channel_id", "message_ids": [...]}, ...]
  // Повышение после смены фамилии (modules/promotions.ts, раздел /настройки → «Повышение»)
  PROMOTION_CHANNEL: "promotion_requests_channel_id", // канал «Запрос на повышение»: туда приходят заявки
  PROMOTION_ROLE: "promotion_rank1_role_id", // роль 1 ранга до смены фамилии: только она подаёт заявку
} as const;

export type SettingKey = (typeof Setting)[keyof typeof Setting];

/** Ключ лог-канала категории (или общего канала, category = LOG_DEFAULT_KEY). */
export function logChannelKey(category: string): string {
  return `log_${category}_channel_id`;
}
