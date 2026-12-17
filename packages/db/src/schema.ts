/**
 * Схема базы бота семьи. Создана один в один по `database/schema.py` старого бота и его миграциям Alembic
 * до `0013_transport`; с переходом на нового бота схемой владеет этот файл и миграции Drizzle (drizzle/).
 *
 * Правила:
 * - Схему меняем только миграциями: правка здесь → `pnpm --filter @shelby/db db:generate --name …` →
 *   проверить SQL → применяет pre-deploy (`pnpm bot:migrate`). `drizzle-kit push` не используем.
 * - Типы как у SQLAlchemy на MySQL: Integer → INT, Text → TEXT, String(n) → VARCHAR(n),
 *   Float → FLOAT, Discord ID → BIGINT (в TypeScript строка, см. columns.ts).
 * - Время — строки ISO по Москве (nowIso), флаги — INT 0/1, списки ID — JSON в TEXT. Это таблицы бота семьи;
 *   в таблицах сайта и EMS (auth_*, ems_*) время — DATETIME(3) в UTC, флаги — BOOLEAN.
 * - Имена индексов, уникальных ключей и внешних ключей — как в базе. Безымянные ограничения
 *   SQLAlchemy MySQL называл сам: UNIQUE по колонке — именем колонки, внешний ключ — `<таблица>_ibfk_N`,
 *   а для колонки внешнего ключа без своего индекса создавал индекс с именем колонки. Такие имена помечены
 *   «имя от MySQL». В новых таблицах давать имена явно.
 *
 * Таблицы — ENGINE=InnoDB, utf8mb4, utf8mb4_unicode_ci. Drizzle эти опции не описывает: в 0000_baseline
 * они дописаны вручную, в миграции с новой таблицей их тоже нужно дописать (check-schema проверит).
 */
import {
  bigint,
  boolean,
  datetime,
  float,
  foreignKey,
  index,
  int,
  mediumtext,
  mysqlTable,
  primaryKey,
  text,
  unique,
  varchar,
} from "drizzle-orm/mysql-core";
import { discordId } from "./columns";

/** Автоинкрементный id (INT AUTO_INCREMENT PRIMARY KEY). */
const id = () => int("id").autoincrement().primaryKey();

// ---------------- Общие таблицы ----------------

/** Настройки сервера: ключи из utils/keys.py (класс Setting), значение — JSON. */
export const settings = mysqlTable("settings", {
  key: varchar("key", { length: 191 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at"),
  updatedBy: discordId("updated_by"),
});

export const users = mysqlTable("users", {
  discordId: discordId("discord_id").primaryKey(),
  username: text("username"),
  globalName: text("global_name"),
  faction: text("faction"),
  realName: text("real_name"),
  age: int("age"),
  static: text("static"),
  inGameNick: text("in_game_nick"),
  source: text("source"),
  status: varchar("status", { length: 32 }).default("none"),
  points: int("points").default(100),
  acceptedBy: discordId("accepted_by"),
  verifiedBy: discordId("verified_by"),
  joinedAt: text("joined_at"),
  leftAt: text("left_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  /** Дата рождения ISO YYYY-MM-DD или --MM-DD без года. Миграция 0006, поэтому в конце таблицы. */
  birthday: text("birthday"),
});

export const applications = mysqlTable(
  "applications",
  {
    id: id(),
    discordId: discordId("discord_id").notNull(),
    username: text("username"),
    globalName: text("global_name"),
    threadId: discordId("thread_id"),
    messageId: discordId("message_id"),
    status: varchar("status", { length: 32 }).notNull().default("draft"),
    claimedBy: discordId("claimed_by"),
    acceptedBy: discordId("accepted_by"),
    rejectedBy: discordId("rejected_by"),
    rejectReason: text("reject_reason"),
    age: int("age"),
    faction: text("faction"),
    realName: text("real_name"),
    static: text("static"),
    inGameNick: text("in_game_nick"),
    source: text("source"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    /** Миграция 0006. */
    birthday: text("birthday"),
  },
  (t) => [
    index("idx_applications_user").on(t.discordId, t.status),
    index("idx_applications_thread").on(t.threadId),
  ],
);

export const warnings = mysqlTable(
  "warnings",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    authorId: discordId("author_id").notNull(),
    reason: text("reason").notNull(),
    active: int("active").default(1),
    createdAt: text("created_at").notNull(),
    removedAt: text("removed_at"),
    removedBy: discordId("removed_by"),
    removeReason: text("remove_reason"),
    /** ISO МСК; NULL — бессрочный. Истёкшие снимает планировщик модерации. */
    expiresAt: varchar("expires_at", { length: 40 }),
    evidence: text("evidence"),
  },
  (t) => [index("idx_warnings_user").on(t.userId, t.active)],
);

/**
 * Предупреждения автомодерации (веб-панель, «Модерирование»): нарушение фильтра с действием «Предупреждение».
 * По числу действующих (reset = 0, не старше срока из automod_ladder) бот выполняет ступень наказаний.
 * created_at — ISO МСК, как у выговоров.
 */
export const automodStrikes = mysqlTable(
  "automod_strikes",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    filter: varchar("filter", { length: 24 }).notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    /** Номер ступени, которую выполнил бот (с 1); NULL — без ступени. */
    step: int("step"),
    reset: int("reset").notNull().default(0),
    createdAt: varchar("created_at", { length: 40 }).notNull(),
  },
  (t) => [index("ix_automod_strikes_user").on(t.userId, t.reset)],
);

/**
 * Напоминания по расписанию (веб-панель → «Напоминания»). Создаёт и правит сайт, отправляет бот.
 * schedule — JSON расписания (`ReminderSchedule` в @shelby/core), время — в поясе `server_timezone`.
 * next_at — следующая отправка, ISO UTC (`toISOString`); NULL — больше не будет. Бот «забирает» напоминание
 * условием next_at = прежнему значению: повторная проверка не отправит его дважды.
 */
export const reminders = mysqlTable(
  "reminders",
  {
    id: id(),
    title: varchar("title", { length: 256 }).notNull(),
    text: text("text").notNull(),
    color: int("color"),
    /** channel | dm */
    target: varchar("target", { length: 8 }).notNull(),
    channelId: discordId("channel_id"),
    userId: discordId("user_id"),
    /** JSON-массивы ID строками */
    mentionRoles: text("mention_roles"),
    mentionUsers: text("mention_users"),
    schedule: text("schedule").notNull(),
    enabled: int("enabled").notNull().default(1),
    nextAt: varchar("next_at", { length: 32 }),
    lastSentAt: varchar("last_sent_at", { length: 32 }),
    lastError: varchar("last_error", { length: 500 }),
    sentCount: int("sent_count").notNull().default(0),
    createdBy: discordId("created_by").notNull(),
    createdAt: varchar("created_at", { length: 32 }).notNull(),
    updatedAt: varchar("updated_at", { length: 32 }).notNull(),
  },
  (t) => [index("ix_reminders_next").on(t.enabled, t.nextAt)],
);

/** SCoin — игровая валюта блэкджека, отдельно от баллов (веб-панель → «Развлечения»). */
export const scoinAccounts = mysqlTable("scoin_accounts", {
  userId: discordId("user_id").primaryKey(),
  balance: int("balance").notNull(),
  /** Конец последней игры (ISO UTC): задержка между играми. */
  lastGameAt: varchar("last_game_at", { length: 32 }),
  createdAt: varchar("created_at", { length: 32 }).notNull(),
  updatedAt: varchar("updated_at", { length: 32 }).notNull(),
});

/** Движения SCoin: ставки, выигрыши, начисления, правки администратора. */
export const scoinHistory = mysqlTable(
  "scoin_history",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    delta: int("delta").notNull(),
    balanceAfter: int("balance_after").notNull(),
    /** ScoinKind из @shelby/core */
    kind: varchar("kind", { length: 16 }).notNull(),
    note: varchar("note", { length: 500 }),
    actorId: discordId("actor_id"),
    createdAt: varchar("created_at", { length: 32 }).notNull(),
  },
  (t) => [index("ix_scoin_history_user").on(t.userId, t.id)],
);

/**
 * Столы блэкджека. state — JSON `BlackjackState` (колода, дилер, места игроков со ставками).
 * status: waiting (сбор игроков) | playing | finished | cancelled. deadline_at (ISO UTC) — когда начать
 * игру сама или остановить тех, кто не успел; по нему стол доигрывается и после перезапуска бота.
 */
export const blackjackTables = mysqlTable(
  "blackjack_tables",
  {
    id: id(),
    channelId: discordId("channel_id").notNull(),
    messageId: discordId("message_id"),
    hostId: discordId("host_id").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    state: text("state").notNull(),
    deadlineAt: varchar("deadline_at", { length: 32 }),
    createdAt: varchar("created_at", { length: 32 }).notNull(),
    updatedAt: varchar("updated_at", { length: 32 }).notNull(),
  },
  (t) => [index("ix_blackjack_tables_status").on(t.status)],
);

export const pointsHistory = mysqlTable(
  "points_history",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    authorId: discordId("author_id").notNull(),
    amount: int("amount").notNull(),
    balanceAfter: int("balance_after").notNull(),
    reason: text("reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_points_history_user").on(t.userId)],
);

export const nicknameHistory = mysqlTable("nickname_history", {
  id: id(),
  userId: discordId("user_id").notNull(),
  oldNick: text("old_nick"),
  newNick: text("new_nick"),
  autoRestored: int("auto_restored").default(0),
  reason: text("reason"),
  createdAt: text("created_at").notNull(),
});

export const nickExceptions = mysqlTable(
  "nick_exceptions",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    allowedNick: text("allowed_nick").notNull(),
    reason: text("reason"),
    createdBy: discordId("created_by"),
    createdAt: text("created_at").notNull(),
  },
  // Имя от MySQL: Column(unique=True).
  (t) => [unique("user_id").on(t.userId)],
);

export const caseNotes = mysqlTable(
  "case_notes",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    authorId: discordId("author_id").notNull(),
    note: text("note").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_case_notes_user").on(t.userId)],
);

export const caseHistory = mysqlTable(
  "case_history",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    action: text("action").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    authorId: discordId("author_id"),
    reason: text("reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_case_history_user").on(t.userId)],
);

export const logs = mysqlTable("logs", {
  id: id(),
  category: text("category").notNull(),
  action: text("action").notNull(),
  userId: discordId("user_id"),
  actorId: discordId("actor_id"),
  targetId: discordId("target_id"),
  message: text("message"),
  metadata: text("metadata"),
  jumpLink: text("jump_link"),
  createdAt: text("created_at").notNull(),
});

export const tempVoiceChannels = mysqlTable(
  "temp_voice_channels",
  {
    channelId: discordId("channel_id").primaryKey(),
    ownerId: discordId("owner_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_temp_voice_owner").on(t.ownerId)],
);

// ---------------- Контракты (cogs/contracts) ----------------
// Настройки контрактов лежат в settings под ключом Setting.CONTRACTS (JSON), здесь только данные.

export const contractCategories = mysqlTable(
  "contract_categories",
  {
    id: id(),
    name: varchar("name", { length: 100 }).notNull(),
    emoji: text("emoji"),
    position: int("position").notNull().default(0),
    isActive: int("is_active").notNull().default(1),
    /** Переопределение канала отчётов. */
    reportChannelId: discordId("report_channel_id"),
    createdAt: text("created_at").notNull(),
  },
  // Имя от MySQL: UniqueConstraint("name") без имени.
  (t) => [unique("name").on(t.name)],
);

export const contractOptions = mysqlTable(
  "contract_options",
  {
    id: id(),
    categoryId: int("category_id").notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    price: int("price").notNull(),
    emoji: text("emoji"),
    position: int("position").notNull().default(0),
    isActive: int("is_active").notNull().default(1),
    /** FIXED | PER_UNIT */
    pricing: varchar("pricing", { length: 16 }).notNull().default("FIXED"),
    unit: text("unit"),
    allowFractional: int("allow_fractional").notNull().default(0),
    altUnitLabel: text("alt_unit_label"),
    altUnitFactor: float("alt_unit_factor"),
    minQuantity: float("min_quantity"),
    maxQuantity: float("max_quantity"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("ix_contract_options_category_id").on(t.categoryId),
    unique("uq_contract_options_category_name").on(t.categoryId, t.name),
    // Имя от MySQL.
    foreignKey({
      name: "contract_options_ibfk_1",
      columns: [t.categoryId],
      foreignColumns: [contractCategories.id],
    }).onDelete("cascade"),
  ],
);

export const contractPayouts = mysqlTable("contract_payouts", {
  id: id(),
  actorId: discordId("actor_id").notNull(),
  approvedCount: int("approved_count").notNull(),
  rejectedCount: int("rejected_count").notNull(),
  recipientCount: int("recipient_count").notNull(),
  totalAmount: int("total_amount").notNull(),
  fileName: text("file_name"),
  fileContent: text("file_content"),
  createdAt: text("created_at").notNull(),
});

export const contractReports = mysqlTable(
  "contract_reports",
  {
    id: id(),
    // Без каскада: категорию и опцию с отчётами удалить нельзя, иначе пропадёт история.
    categoryId: int("category_id").notNull(),
    optionId: int("option_id").notNull(),
    memberId: discordId("member_id").notNull(),
    staticId: text("static_id").notNull(),
    quantity: float("quantity").notNull(),
    /** Снимок цены на момент подачи. */
    unitPrice: int("unit_price").notNull(),
    totalAmount: int("total_amount").notNull(),
    /** Снимки названий на момент подачи. */
    categoryName: text("category_name").notNull(),
    optionName: text("option_name").notNull(),
    unit: text("unit"),
    /** Ссылка, вставленная автором, или вложение Discord (если бакета нет). */
    imageUrl: text("image_url"),
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    /** PENDING | APPROVED | REJECTED */
    status: varchar("status", { length: 16 }).notNull().default("PENDING"),
    rejectReason: text("reject_reason"),
    paid: int("paid").notNull().default(0),
    payoutId: int("payout_id"),
    reviewedBy: discordId("reviewed_by"),
    reviewedAt: text("reviewed_at"),
    createdAt: varchar("created_at", { length: 40 }).notNull(),
    /** Ключ скриншота в S3-бакете. Добавлен миграцией 0003, поэтому в конце таблицы. */
    imageKey: text("image_key"),
  },
  (t) => [
    index("idx_contract_reports_status").on(t.status, t.paid),
    index("idx_contract_reports_member").on(t.memberId),
    index("idx_contract_reports_created").on(t.createdAt),
    // Имена от MySQL: внешние ключи без имени и индексы под них.
    index("category_id").on(t.categoryId),
    index("option_id").on(t.optionId),
    index("payout_id").on(t.payoutId),
    foreignKey({
      name: "contract_reports_ibfk_1",
      columns: [t.categoryId],
      foreignColumns: [contractCategories.id],
    }),
    foreignKey({
      name: "contract_reports_ibfk_2",
      columns: [t.optionId],
      foreignColumns: [contractOptions.id],
    }),
    foreignKey({
      name: "contract_reports_ibfk_3",
      columns: [t.payoutId],
      foreignColumns: [contractPayouts.id],
    }),
  ],
);

/**
 * Ответственные роли. category_id = 0 — общая привязка, иначе переопределение для категории
 * (0 вместо NULL, чтобы работал уникальный ключ).
 */
export const contractRoleBindings = mysqlTable(
  "contract_role_bindings",
  {
    id: id(),
    categoryId: int("category_id").notNull().default(0),
    roleId: discordId("role_id").notNull(),
    mention: int("mention").notNull().default(1),
    canReview: int("can_review").notNull().default(1),
    canPayout: int("can_payout").notNull().default(1),
    canCatalog: int("can_catalog").notNull().default(0),
    canSettings: int("can_settings").notNull().default(0),
    updatedBy: discordId("updated_by"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [unique("uq_contract_role_bindings_category_role").on(t.categoryId, t.roleId)],
);

export const contractPanels = mysqlTable("contract_panels", {
  messageId: discordId("message_id").primaryKey(),
  channelId: discordId("channel_id").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Личные настройки уведомлений участника. Нет строки — действуют настройки сервера. */
export const contractNotifyPrefs = mysqlTable("contract_notify_prefs", {
  memberId: discordId("member_id").primaryKey(),
  /** DM | OFF (старое CHANNEL читается как DM) */
  delivery: varchar("delivery", { length: 16 }).notNull(),
  /** Через запятую: submitted,approved,rejected */
  events: varchar("events", { length: 64 }).notNull(),
  updatedAt: text("updated_at").notNull(),
});

// ---------------- Чёрный список (cogs/blacklist.py) ----------------
// Запись ищется по статику и/или Discord ID. Вынесенные записи не удаляются: active = 0.

export const blacklist = mysqlTable(
  "blacklist",
  {
    id: id(),
    static: varchar("static", { length: 64 }),
    discordId: discordId("discord_id"),
    reason: text("reason").notNull(),
    evidence: text("evidence"),
    active: int("active").notNull().default(1),
    addedBy: discordId("added_by").notNull(),
    createdAt: text("created_at").notNull(),
    updatedBy: discordId("updated_by"),
    updatedAt: text("updated_at"),
    removedBy: discordId("removed_by"),
    removedAt: text("removed_at"),
    removeReason: text("remove_reason"),
  },
  (t) => [
    index("idx_blacklist_discord").on(t.discordId, t.active),
    index("idx_blacklist_static").on(t.static, t.active),
  ],
);

// ---------------- Предложения (cogs/suggestions.py) ----------------

export const suggestions = mysqlTable("suggestions", {
  id: id(),
  authorId: discordId("author_id").notNull(),
  title: text("title").notNull(),
  text: text("text").notNull(),
  channelId: discordId("channel_id"),
  messageId: discordId("message_id"),
  /** OPEN | ACCEPTED | REJECTED */
  status: varchar("status", { length: 16 }).notNull().default("OPEN"),
  decidedBy: discordId("decided_by"),
  decidedAt: text("decided_at"),
  decisionComment: text("decision_comment"),
  createdAt: text("created_at").notNull(),
});

/** Голоса анонимные: в сообщении видно только количество, кто как голосовал — только в базе. */
export const suggestionVotes = mysqlTable(
  "suggestion_votes",
  {
    suggestionId: int("suggestion_id").notNull(),
    userId: discordId("user_id").notNull(),
    /** 1 — за, -1 — против */
    vote: int("vote").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.suggestionId, t.userId] }),
    // Имя от MySQL.
    foreignKey({
      name: "suggestion_votes_ibfk_1",
      columns: [t.suggestionId],
      foreignColumns: [suggestions.id],
    }).onDelete("cascade"),
  ],
);

// ---------------- Роли за реакцию (cogs/reactionroles.py) ----------------

export const reactionRolePanels = mysqlTable(
  "reaction_role_panels",
  {
    id: id(),
    title: text("title").notNull(),
    description: text("description"),
    /** BUTTONS | REACTIONS */
    mode: varchar("mode", { length: 16 }).notNull().default("BUTTONS"),
    /** Канал или публикация форума, где опубликована панель. */
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    createdBy: discordId("created_by"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_reaction_role_panels_message").on(t.messageId)],
);

export const reactionRoleItems = mysqlTable(
  "reaction_role_items",
  {
    id: id(),
    panelId: int("panel_id").notNull(),
    roleId: discordId("role_id").notNull(),
    emoji: text("emoji"),
    label: text("label"),
    position: int("position").notNull().default(0),
  },
  (t) => [
    index("ix_reaction_role_items_panel_id").on(t.panelId),
    unique("uq_reaction_role_items_panel_role").on(t.panelId, t.roleId),
    // Имя от MySQL.
    foreignKey({
      name: "reaction_role_items_ibfk_1",
      columns: [t.panelId],
      foreignColumns: [reactionRolePanels.id],
    }).onDelete("cascade"),
  ],
);

// ---------------- Игры (cogs/games.py) ----------------

export const games = mysqlTable(
  "games",
  {
    id: id(),
    name: varchar("name", { length: 100 }).notNull(),
    imageUrl: text("image_url"),
    roleId: discordId("role_id"),
    /** Куда публиковать по умолчанию: канал, форум или публикация форума. */
    channelId: discordId("channel_id"),
    createdAt: text("created_at").notNull(),
    /** Выключенную игру нельзя анонсировать (веб-панель, П10). Миграция 0036. */
    enabled: int("enabled").notNull().default(1),
  },
  // Имя от MySQL: UniqueConstraint("name") без имени.
  (t) => [unique("name").on(t.name)],
);

export const gameEvents = mysqlTable(
  "game_events",
  {
    id: id(),
    gameId: int("game_id"),
    /** Снимок названия и картинки на момент анонса. */
    gameName: text("game_name").notNull(),
    imageUrl: text("image_url"),
    roleId: discordId("role_id"),
    authorId: discordId("author_id").notNull(),
    channelId: discordId("channel_id").notNull(),
    messageId: discordId("message_id"),
    startsAt: varchar("starts_at", { length: 40 }).notNull(),
    extra: text("extra"),
    /** SCHEDULED | STARTED | CANCELLED | FINISHED (пост ждёт удаления) | DELETED (пост удалён) */
    status: varchar("status", { length: 16 }).notNull().default("SCHEDULED"),
    createdAt: text("created_at").notNull(),
    /** Когда нажали «Завершить игру»: пост удаляется через 3 минуты. Миграция 0009. */
    finishedAt: varchar("finished_at", { length: 40 }),
    /** JSON-массив ID сообщений «начинается!»: удаляются вместе с постом. Миграция 0011. */
    noticeIds: text("notice_ids"),
  },
  (t) => [
    index("idx_game_events_status").on(t.status, t.startsAt),
    // Имена от MySQL.
    index("game_id").on(t.gameId),
    foreignKey({ name: "game_events_ibfk_1", columns: [t.gameId], foreignColumns: [games.id] }).onDelete(
      "set null",
    ),
  ],
);

export const gameParticipants = mysqlTable(
  "game_participants",
  {
    eventId: int("event_id").notNull(),
    userId: discordId("user_id").notNull(),
    joinedAt: varchar("joined_at", { length: 40 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    // Имя от MySQL.
    foreignKey({
      name: "game_participants_ibfk_1",
      columns: [t.eventId],
      foreignColumns: [gameEvents.id],
    }).onDelete("cascade"),
  ],
);

// ---------------- Задачи (cogs/tasks.py) ----------------

export const tasks = mysqlTable(
  "tasks",
  {
    id: id(),
    title: text("title").notNull(),
    description: text("description"),
    /** 1 — срочно, 2 — обычный, 3 — низкий */
    priority: int("priority").notNull(),
    authorId: discordId("author_id").notNull(),
    /** Кому задача: роль (первая из выбранных) или конкретный человек. */
    assigneeRoleId: discordId("assignee_role_id"),
    assigneeUserId: discordId("assignee_user_id"),
    /** Публикация форума задач. */
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    /** OPEN | IN_PROGRESS | DONE */
    status: varchar("status", { length: 16 }).notNull().default("OPEN"),
    takenBy: discordId("taken_by"),
    takenAt: varchar("taken_at", { length: 40 }),
    completedAt: varchar("completed_at", { length: 40 }),
    createdAt: varchar("created_at", { length: 40 }).notNull(),
    /** JSON-массив ID всех выбранных ролей; у старых задач пусто. Миграция 0009. */
    assigneeRoleIds: text("assignee_role_ids"),
  },
  (t) => [index("idx_tasks_taken_by").on(t.takenBy, t.takenAt), index("idx_tasks_status").on(t.status)],
);

// ---------------- Помощь с заданиями БП (cogs/bphelp.py) ----------------

export const bpHelpTickets = mysqlTable(
  "bp_help_tickets",
  {
    id: id(),
    authorId: discordId("author_id").notNull(),
    /** Какое задание. */
    title: text("title").notNull(),
    /** Что не получается. */
    description: text("description"),
    /** Публикация в форуме помощи. */
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    /** OPEN | CLOSED */
    status: varchar("status", { length: 16 }).notNull().default("OPEN"),
    closedBy: discordId("closed_by"),
    closedAt: varchar("closed_at", { length: 40 }),
    createdAt: varchar("created_at", { length: 40 }).notNull(),
  },
  (t) => [index("idx_bp_help_channel").on(t.channelId), index("idx_bp_help_created").on(t.createdAt)],
);

// ---------------- Транспорт семьи (cogs/transport.py) ----------------

export const vehicles = mysqlTable("vehicles", {
  id: id(),
  name: text("name").notNull(),
  /** Тип: «Авто», «Вертолёт», «Лодка»… — от него зависит эмодзи. */
  kind: text("kind"),
  /** Номер. */
  plate: text("plate"),
  /** JSON-массив ID ролей, которым можно брать; пусто — вся семья. */
  roleIds: text("role_ids"),
  /** ACTIVE | REPAIR | DELETED */
  status: varchar("status", { length: 16 }).notNull().default("ACTIVE"),
  /** Активная бронь; условный UPDATE по ней не даёт занять машину дважды. */
  bookingId: int("booking_id"),
  createdAt: varchar("created_at", { length: 40 }).notNull(),
});

export const vehicleBookings = mysqlTable(
  "vehicle_bookings",
  {
    id: id(),
    vehicleId: int("vehicle_id").notNull(),
    userId: discordId("user_id").notNull(),
    startedAt: varchar("started_at", { length: 40 }).notNull(),
    endsAt: varchar("ends_at", { length: 40 }).notNull(),
    /** Напоминание за 5 минут отправлено. */
    reminded: int("reminded").notNull().default(0),
    /** NULL — бронь активна. */
    releasedAt: varchar("released_at", { length: 40 }),
    releasedBy: discordId("released_by"),
    /** self | expired | staff | left */
    releaseReason: varchar("release_reason", { length: 16 }),
  },
  (t) => [
    index("idx_vehicle_bookings_active").on(t.releasedAt, t.endsAt),
    index("idx_vehicle_bookings_user").on(t.userId, t.releasedAt),
    index("idx_vehicle_bookings_vehicle").on(t.vehicleId, t.startedAt),
  ],
);

// ---------------- Заявки на смену ника или фракции (cogs/changerequests.py) ----------------

export const changeRequests = mysqlTable(
  "change_requests",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    /** nick | faction */
    kind: varchar("kind", { length: 16 }).notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value").notNull(),
    reason: text("reason"),
    /** PENDING | APPROVED | REJECTED */
    status: varchar("status", { length: 16 }).notNull().default("PENDING"),
    /** Сообщение заявки в канале руководства. */
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    reviewedBy: discordId("reviewed_by"),
    reviewComment: text("review_comment"),
    reviewedAt: varchar("reviewed_at", { length: 40 }),
    createdAt: varchar("created_at", { length: 40 }).notNull(),
  },
  (t) => [index("idx_change_requests_user").on(t.userId, t.kind, t.status)],
);

// ---------------- Заявки на повышение после смены фамилии (modules/promotions.ts) ----------------

export const promotionRequests = mysqlTable(
  "promotion_requests",
  {
    id: id(),
    userId: discordId("user_id").notNull(),
    /** Ник в игре в деле на момент подачи и новый (с фамилией семьи). */
    oldNick: text("old_nick"),
    newNick: text("new_nick").notNull(),
    /** Имя файла скриншота во вложениях сообщения заявки (attachment://…). */
    screenshotName: varchar("screenshot_name", { length: 64 }),
    /** PENDING | APPROVED | REJECTED | CANCELLED */
    status: varchar("status", { length: 16 }).notNull().default("PENDING"),
    /** Сообщение заявки в канале запросов на повышение. */
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    /** JSON-массив ID выданных ролей (при одобрении). */
    givenRoles: text("given_roles"),
    reviewedBy: discordId("reviewed_by"),
    reviewComment: text("review_comment"),
    reviewedAt: varchar("reviewed_at", { length: 40 }),
    createdAt: varchar("created_at", { length: 40 }).notNull(),
  },
  (t) => [index("idx_promotion_requests_user").on(t.userId, t.status)],
);

// ---------------- Сайт: вход (Better Auth) ----------------
// Таблицы Better Auth (apps/web/src/lib/auth.ts). Ключи полей — имена полей Better Auth, колонки — snake_case.
// Время — DATETIME(3) в UTC (пул открыт с timezone 'Z'). В снимок бэкапа не входят: сессии и токены
// не храним в копиях, после восстановления люди входят заново (snapshot-schema.ts, NOT_IN_SNAPSHOT).

const authId = () => varchar("id", { length: 64 }).primaryKey();
const utc = (name: string) => datetime(name, { mode: "date", fsp: 3 });

/** Пользователь сайта. Входят только через Discord; email Discord не запрашиваем (scope identify). */
export const authUser = mysqlTable(
  "auth_user",
  {
    id: authId(),
    /** Discord ID: по нему сайт находит человека в ems_members. */
    discordId: discordId("discord_id").notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    /** Заглушка `<discordId>@discord.invalid`: Better Auth требует email, настоящий не берём. */
    email: varchar("email", { length: 191 }).notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [unique("uq_auth_user_discord").on(t.discordId), unique("uq_auth_user_email").on(t.email)],
);

export const authSession = mysqlTable(
  "auth_session",
  {
    id: authId(),
    userId: varchar("user_id", { length: 64 }).notNull(),
    token: varchar("token", { length: 191 }).notNull(),
    expiresAt: utc("expires_at").notNull(),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    unique("uq_auth_session_token").on(t.token),
    index("idx_auth_session_user").on(t.userId),
    foreignKey({ name: "fk_auth_session_user", columns: [t.userId], foreignColumns: [authUser.id] }).onDelete(
      "cascade",
    ),
  ],
);

/** Привязка к Discord. Токены Discord сайту не нужны (кроме входа), Better Auth хранит их зашифрованными. */
export const authAccount = mysqlTable(
  "auth_account",
  {
    id: authId(),
    userId: varchar("user_id", { length: 64 }).notNull(),
    accountId: varchar("account_id", { length: 191 }).notNull(),
    providerId: varchar("provider_id", { length: 64 }).notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: utc("access_token_expires_at"),
    refreshTokenExpiresAt: utc("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    unique("uq_auth_account_provider").on(t.providerId, t.accountId),
    index("idx_auth_account_user").on(t.userId),
    foreignKey({ name: "fk_auth_account_user", columns: [t.userId], foreignColumns: [authUser.id] }).onDelete(
      "cascade",
    ),
  ],
);

/** Временные значения Better Auth (state входа через Discord). */
export const authVerification = mysqlTable(
  "auth_verification",
  {
    id: authId(),
    identifier: varchar("identifier", { length: 191 }).notNull(),
    value: text("value").notNull(),
    expiresAt: utc("expires_at").notNull(),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [index("idx_auth_verification_identifier").on(t.identifier)],
);

// ---------------- EMS ----------------
// Таблицы EMS — с префиксом ems_. Время — DATETIME(3) в UTC.

/**
 * Участники Discord-сервера EMS: кэш, который ведёт бот EMS (apps/bot-ems) по событиям и полной сверке.
 * Ушедших не удаляем: left_at. Поля имени — разбор ника `ОТДЕЛ | Имя Фамилия | Static` (parseEmsNick),
 * nick_issues — несоответствия формату через запятую, пусто — ник по формату.
 */
export const emsMembers = mysqlTable(
  "ems_members",
  {
    discordId: discordId("discord_id").primaryKey(),
    username: varchar("username", { length: 64 }).notNull(),
    globalName: varchar("global_name", { length: 64 }),
    /** Ник на сервере EMS; null — не задан. */
    serverNick: varchar("server_nick", { length: 64 }),
    /** Аватар: серверный, если есть, иначе аккаунта; полный адрес CDN. */
    avatarUrl: varchar("avatar_url", { length: 255 }),
    nickPrefix: varchar("nick_prefix", { length: 64 }),
    firstName: varchar("first_name", { length: 64 }),
    lastName: varchar("last_name", { length: 64 }),
    staticId: varchar("static_id", { length: 16 }),
    nickIssues: varchar("nick_issues", { length: 128 }).notNull().default(""),
    joinedAt: utc("joined_at"),
    /** Ушёл с сервера; null — на сервере. */
    leftAt: utc("left_at"),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [index("idx_ems_members_left").on(t.leftAt), index("idx_ems_members_static").on(t.staticId)],
);

/** Роли участника на сервере EMS (кэш бота). */
export const emsMemberRoles = mysqlTable(
  "ems_member_roles",
  {
    discordId: discordId("discord_id").notNull(),
    roleId: discordId("role_id").notNull(),
  },
  (t) => [
    primaryKey({ name: "pk_ems_member_roles", columns: [t.discordId, t.roleId] }),
    index("idx_ems_member_roles_role").on(t.roleId),
    foreignKey({
      name: "fk_ems_member_roles_member",
      columns: [t.discordId],
      foreignColumns: [emsMembers.discordId],
    }).onDelete("cascade"),
  ],
);

/** Роли сервера EMS (кэш бота): для выбора роли в настройках по названию. */
export const emsRoles = mysqlTable("ems_roles", {
  roleId: discordId("role_id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  color: int("color").notNull().default(0),
  position: int("position").notNull().default(0),
  /** Роль бота или интеграции: её нельзя выдать вручную. */
  managed: boolean("managed").notNull().default(false),
  /** Удалена на сервере. */
  deletedAt: utc("deleted_at"),
  updatedAt: utc("updated_at").notNull(),
});

/**
 * Настройки EMS, которые меняют на сайте (ID ролей и каналов — не в переменных окружения, §Ж2).
 * Значение — JSON. Роль сотрудника EMS отсюда переехала в ems_role_map (миграция 0003).
 */
export const emsSettings = mysqlTable("ems_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: utc("updated_at").notNull(),
  updatedBy: discordId("updated_by"),
});

/**
 * Ж2: роль Discord сервера EMS → роль сайта (`EMS_SITE_ROLES` в @shelby/core/site).
 * department — для роли «Отдел» обязателен, для должностей можно указать, для остальных — null.
 */
export const emsRoleMap = mysqlTable(
  "ems_role_map",
  {
    id: int("id").autoincrement().primaryKey(),
    discordRoleId: discordId("discord_role_id").notNull(),
    siteRole: varchar("site_role", { length: 32 }).notNull(),
    /** Пустая строка — без отдела: NULL в уникальном ключе MySQL не сравнивается. */
    department: varchar("department", { length: 8 }).notNull().default(""),
    createdAt: utc("created_at").notNull(),
    createdBy: discordId("created_by"),
  },
  (t) => [unique("uq_ems_role_map").on(t.discordRoleId, t.siteRole, t.department)],
);

/** Ж2: точечные права человеку или роли Discord (`EmsGrant` в @shelby/core/site). История — в ems_audit_log. */
export const emsGrants = mysqlTable(
  "ems_grants",
  {
    id: int("id").autoincrement().primaryKey(),
    /** user — Discord ID человека, role — ID роли Discord. */
    subject: varchar("subject", { length: 8 }).notNull(),
    subjectId: discordId("subject_id").notNull(),
    permission: varchar("permission", { length: 32 }).notNull(),
    object: varchar("object", { length: 32 }).notNull(),
    /** own | department | all */
    scope: varchar("scope", { length: 16 }).notNull(),
    department: varchar("department", { length: 8 }).notNull().default(""),
    /** allow | deny */
    effect: varchar("effect", { length: 8 }).notNull(),
    note: varchar("note", { length: 255 }).notNull().default(""),
    createdAt: utc("created_at").notNull(),
    createdBy: discordId("created_by"),
  },
  (t) => [unique("uq_ems_grants").on(t.subject, t.subjectId, t.permission, t.object, t.scope, t.department)],
);

/**
 * Ж6: журнал действий — кто, когда, что, старое и новое значение, ссылка на объект.
 * actor_id NULL — бот EMS или система. Значения — JSON.
 */
export const emsAuditLog = mysqlTable(
  "ems_audit_log",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    at: utc("at").notNull(),
    actorId: discordId("actor_id"),
    /** Что сделано: role_map.add, grant.remove, member.roles… */
    action: varchar("action", { length: 64 }).notNull(),
    /** Тип объекта: role_map, grant, member, report… */
    objectType: varchar("object_type", { length: 32 }).notNull(),
    objectId: varchar("object_id", { length: 64 }),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    summary: varchar("summary", { length: 500 }).notNull().default(""),
  },
  (t) => [
    index("ix_ems_audit_at").on(t.at),
    index("ix_ems_audit_object").on(t.objectType, t.objectId),
    index("ix_ems_audit_actor").on(t.actorId),
  ],
);

/**
 * Режим ✎ (§13): тексты, ссылки и картинки страниц, которые правит техадминистратор.
 * Блок — страница (адрес) + ключ; value — JSON блока (`SiteBlock` в @shelby/core/site), version — для
 * защиты от одновременной правки. Нет строки — страница показывает текст по умолчанию из кода.
 */
export const siteContent = mysqlTable(
  "site_content",
  {
    page: varchar("page", { length: 128 }).notNull(),
    key: varchar("key", { length: 64 }).notNull(),
    value: text("value").notNull(),
    version: int("version").notNull().default(1),
    updatedAt: utc("updated_at").notNull(),
    updatedBy: discordId("updated_by"),
  },
  (t) => [primaryKey({ name: "site_content_pk", columns: [t.page, t.key] })],
);

/**
 * А5: уведомления на сайте. category — фильтр страницы уведомлений; reminder — группа уведомления
 * (`NOTIFICATION_GROUPS`, №114), NULL — у записей до №114. dedupe_key — повтор не создаёт дубль.
 */
export const siteNotifications = mysqlTable(
  "site_notifications",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    recipientId: discordId("recipient_id").notNull(),
    category: varchar("category", { length: 16 }).notNull(),
    reminder: varchar("reminder", { length: 16 }),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body").notNull(),
    link: varchar("link", { length: 255 }),
    dedupeKey: varchar("dedupe_key", { length: 128 }),
    createdAt: utc("created_at").notNull(),
    readAt: utc("read_at"),
  },
  (t) => [
    index("ix_site_notifications_recipient").on(t.recipientId, t.id),
    unique("uq_site_notifications_dedupe").on(t.recipientId, t.dedupeKey),
  ],
);

/** А5: настройки групп уведомлений (reminder — группа) — отдельно на сайте и в Discord. Нет строки — всё включено. */
export const siteNotificationPrefs = mysqlTable(
  "site_notification_prefs",
  {
    discordId: discordId("discord_id").notNull(),
    reminder: varchar("reminder", { length: 16 }).notNull(),
    site: boolean("site").notNull().default(true),
    discord: boolean("discord").notNull().default(true),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [primaryKey({ name: "site_notification_prefs_pk", columns: [t.discordId, t.reminder] })],
);

/**
 * Очередь сообщений в Discord сервера EMS: сайт пишет, бот EMS доставляет с повтором.
 * kind: dm | channel; target — Discord ID человека или канала; payload — JSON `OutboxMessage`.
 * status: pending → sending → sent | failed. Транзитная таблица: в снимок бэкапа не попадает.
 */
export const emsOutbox = mysqlTable(
  "ems_outbox",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    kind: varchar("kind", { length: 8 }).notNull(),
    target: discordId("target").notNull(),
    payload: text("payload").notNull(),
    status: varchar("status", { length: 8 }).notNull().default("pending"),
    attempts: int("attempts").notNull().default(0),
    nextAttemptAt: utc("next_attempt_at").notNull(),
    lockedUntil: utc("locked_until"),
    lastError: varchar("last_error", { length: 500 }),
    dedupeKey: varchar("dedupe_key", { length: 128 }),
    notificationId: bigint("notification_id", { mode: "number" }),
    createdAt: utc("created_at").notNull(),
    sentAt: utc("sent_at"),
  },
  (t) => [
    index("ix_ems_outbox_due").on(t.status, t.nextAttemptAt),
    unique("uq_ems_outbox_dedupe").on(t.dedupeKey),
  ],
);

// ---------------- Формы EMS (этап 5, §8, Ж3) ----------------

/**
 * Каналы сервера EMS, которые техадминистратор добавил в /admin/discord: текстовые — вебхуком канала (из них
 * выбирают канал формы, PSID, брифингов…, Ж3, Ж5), голосовые — по ID и названию (для экзаменов). Бота на
 * сервере EMS нет: сайт пишет в канал только вебхуком. type — тип канала Discord: 0 текстовый, 2 голосовой.
 */
export const emsChannels = mysqlTable("ems_channels", {
  channelId: discordId("channel_id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  type: int("type").notNull().default(0),
  position: int("position").notNull().default(0),
  /** Название категории, если канал в ней. */
  parentName: varchar("parent_name", { length: 100 }),
  /** Вебхук канала (ID и секрет из ссылки вебхука): им бот EMS пишет и правит свои сообщения. */
  webhookId: discordId("webhook_id"),
  webhookToken: varchar("webhook_token", { length: 128 }),
  deletedAt: utc("deleted_at"),
  updatedAt: utc("updated_at").notNull(),
});

/**
 * Форма (Ж3). draft — схема в работе (JSON `FormSchema`), published_version — номер последней опубликованной
 * версии (NULL — не опубликована). department — отдел формы, пустая строка — общая.
 * rights_object и report_kind — чем форма является для прав (§7.5): от них зависит, кто рассматривает.
 */
export const emsForms = mysqlTable(
  "ems_forms",
  {
    id: int("id").autoincrement().primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description").notNull(),
    department: varchar("department", { length: 8 }).notNull().default(""),
    audience: varchar("audience", { length: 16 }).notNull().default("ems"),
    rightsObject: varchar("rights_object", { length: 16 }).notNull().default("forms"),
    reportKind: varchar("report_kind", { length: 16 }),
    /** Кадровая форма (Д5): перевод, перевод из EMS, переаттестация, блат, помощь старшего состава. */
    staffKind: varchar("staff_kind", { length: 16 }),
    anonymous: boolean("anonymous").notNull().default(false),
    channelId: discordId("channel_id"),
    draft: text("draft").notNull(),
    /** Счётчик правок черновика конструктора: два редактора не затирают друг друга. */
    draftRevision: int("draft_revision").notNull().default(1),
    publishedVersion: int("published_version"),
    archivedAt: utc("archived_at"),
    createdAt: utc("created_at").notNull(),
    createdBy: discordId("created_by"),
    updatedAt: utc("updated_at").notNull(),
    updatedBy: discordId("updated_by"),
  },
  (t) => [unique("uq_ems_forms_slug").on(t.slug)],
);

/** Опубликованные версии формы: заявка показывается по своей версии (приёмка 22). Не меняются. */
export const emsFormVersions = mysqlTable(
  "ems_form_versions",
  {
    formId: int("form_id").notNull(),
    version: int("version").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    schema: text("schema").notNull(),
    publishedAt: utc("published_at").notNull(),
    publishedBy: discordId("published_by"),
  },
  (t) => [primaryKey({ name: "ems_form_versions_pk", columns: [t.formId, t.version] })],
);

/** Черновик заполнения формы: один на человека и форму, автосохранение (§8.1 п. 4). */
export const emsFormDrafts = mysqlTable(
  "ems_form_drafts",
  {
    formId: int("form_id").notNull(),
    authorId: discordId("author_id").notNull(),
    answers: mediumtext("answers").notNull(),
    /** Новая попытка после отказа: номер прошлой заявки. */
    parentId: bigint("parent_id", { mode: "number" }),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [primaryKey({ name: "ems_form_drafts_pk", columns: [t.formId, t.authorId] })],
);

/**
 * Заявка (поданная форма). id — номер заявки, token — непредсказуемая часть публичной ссылки /r/<token>.
 * submit_key — ключ отправки из браузера: повторное нажатие не создаёт вторую заявку.
 * author_name и static_id — из ника на сервере EMS в момент подачи.
 */
export const emsSubmissions = mysqlTable(
  "ems_submissions",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    formId: int("form_id").notNull(),
    formVersion: int("form_version").notNull(),
    authorId: discordId("author_id").notNull(),
    authorName: varchar("author_name", { length: 100 }),
    staticId: varchar("static_id", { length: 16 }),
    answers: mediumtext("answers").notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    token: varchar("token", { length: 32 }).notNull(),
    submitKey: varchar("submit_key", { length: 64 }).notNull(),
    parentId: bigint("parent_id", { mode: "number" }),
    reviewerId: discordId("reviewer_id"),
    takenAt: utc("taken_at"),
    decidedAt: utc("decided_at"),
    decisionComment: varchar("decision_comment", { length: 1000 }),
    /** Отчёт на повышение: ранг автора при подаче и целевой (подставляет сайт, §9.1). */
    rankFrom: int("rank_from"),
    rankTo: int("rank_to"),
    /** Недельник подан вне окна Чт 00:00 — Сб 23:59 МСК. */
    late: boolean("late").notNull().default(false),
    /** Версия нормативов отдела формы на момент подачи (Ж4); null — нормативов не было. */
    normsVersion: int("norms_version"),
    /** Кадровое заявление: отдел, по которому решается (перевод — куда, блат — отдел автора). */
    department: varchar("department", { length: 8 }),
    /** О ком заявка, кроме автора: помогавший старший состав (помощь СС). */
    subjectId: discordId("subject_id"),
    subjectName: varchar("subject_name", { length: 100 }),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    unique("uq_ems_submissions_token").on(t.token),
    unique("uq_ems_submissions_submit_key").on(t.submitKey),
    index("ix_ems_submissions_author").on(t.authorId, t.id),
    index("ix_ems_submissions_form_status").on(t.formId, t.status),
  ],
);

/** История заявки: каждое действие и решение (§8.2), с прежними ответами при правке. */
export const emsSubmissionEvents = mysqlTable(
  "ems_submission_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    submissionId: bigint("submission_id", { mode: "number" }).notNull(),
    at: utc("at").notNull(),
    actorId: discordId("actor_id"),
    action: varchar("action", { length: 16 }).notNull(),
    fromStatus: varchar("from_status", { length: 12 }),
    toStatus: varchar("to_status", { length: 12 }).notNull(),
    comment: varchar("comment", { length: 1000 }),
    /** Ответы до правки автором (JSON) — история не теряется. */
    previous: mediumtext("previous"),
  },
  (t) => [index("ix_ems_submission_events_submission").on(t.submissionId, t.id)],
);

/**
 * Файлы форм в бакете (`forms/…`): чей, какой, к какой заявке прикреплён. Ссылку на загрузку сайт выдаёт
 * только с записью здесь; при отправке файлы проверяются по этой таблице.
 */
export const emsMedia = mysqlTable(
  "ems_media",
  {
    key: varchar("key", { length: 64 }).primaryKey(),
    ownerId: discordId("owner_id").notNull(),
    kind: varchar("kind", { length: 8 }).notNull(),
    mime: varchar("mime", { length: 128 }).notNull(),
    size: int("size").notNull(),
    submissionId: bigint("submission_id", { mode: "number" }),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [
    index("ix_ems_media_owner").on(t.ownerId, t.createdAt),
    index("ix_ems_media_submission").on(t.submissionId),
  ],
);

// ---------------- Публичный EMS (этап 6) ----------------

/** Главы устава (Б2). Порядок — по номеру. */
export const emsCharterChapters = mysqlTable(
  "ems_charter_chapters",
  {
    id: int("id").autoincrement().primaryKey(),
    number: int("number").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    updatedAt: utc("updated_at").notNull(),
    updatedBy: discordId("updated_by"),
  },
  (t) => [unique("uq_ems_charter_chapters_number").on(t.number)],
);

/**
 * Статьи устава. version растёт при каждой правке текста, прошлое — в ems_charter_article_versions:
 * шпаргалка видит, что статья изменилась, и может показать, что было. deleted_at — статья убрана, но
 * шпаргалки на неё ещё ссылаются.
 */
export const emsCharterArticles = mysqlTable(
  "ems_charter_articles",
  {
    id: int("id").autoincrement().primaryKey(),
    chapterId: int("chapter_id").notNull(),
    number: varchar("number", { length: 16 }).notNull(),
    title: varchar("title", { length: 300 }).notNull().default(""),
    body: mediumtext("body").notNull(),
    version: int("version").notNull().default(1),
    updatedAt: utc("updated_at").notNull(),
    updatedBy: discordId("updated_by"),
    deletedAt: utc("deleted_at"),
  },
  (t) => [index("ix_ems_charter_articles_chapter").on(t.chapterId)],
);

/** Прошлые редакции статьи: строка — как статья выглядела в версии version, до правки. */
export const emsCharterArticleVersions = mysqlTable(
  "ems_charter_article_versions",
  {
    articleId: int("article_id").notNull(),
    version: int("version").notNull(),
    number: varchar("number", { length: 16 }).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    body: mediumtext("body").notNull(),
    savedAt: utc("saved_at").notNull(),
    savedBy: discordId("saved_by"),
  },
  (t) => [primaryKey({ name: "ems_charter_article_versions_pk", columns: [t.articleId, t.version] })],
);

/** Личные шпаргалки по уставу: у человека несколько, со своим порядком. Оригинал не меняют. */
export const emsCheatsheets = mysqlTable(
  "ems_cheatsheets",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: discordId("owner_id").notNull(),
    title: varchar("title", { length: 100 }).notNull(),
    sort: int("sort").notNull().default(0),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [index("ix_ems_cheatsheets_owner").on(t.ownerId, t.sort)],
);

/** Пункт шпаргалки: статья, своя заметка, порядок. seen_version — какую редакцию статьи человек видел. */
export const emsCheatsheetItems = mysqlTable(
  "ems_cheatsheet_items",
  {
    sheetId: int("sheet_id").notNull(),
    articleId: int("article_id").notNull(),
    note: text("note").notNull(),
    sort: int("sort").notNull().default(0),
    seenVersion: int("seen_version").notNull(),
    addedAt: utc("added_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "ems_cheatsheet_items_pk", columns: [t.sheetId, t.articleId] }),
    index("ix_ems_cheatsheet_items_article").on(t.articleId),
  ],
);

/** Категории прейскуранта (Б4). */
export const emsPriceCategories = mysqlTable("ems_price_categories", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 100 }).notNull(),
  sort: int("sort").notNull().default(0),
});

/** Позиции прейскуранта. featured — одна из главных цен на Б1 (не больше пяти). Цена в долларах. */
export const emsPrices = mysqlTable(
  "ems_prices",
  {
    id: int("id").autoincrement().primaryKey(),
    categoryId: int("category_id").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description").notNull(),
    price: int("price").notNull(),
    featured: boolean("featured").notNull().default(false),
    imageKey: varchar("image_key", { length: 64 }),
    sort: int("sort").notNull().default(0),
    updatedAt: utc("updated_at").notNull(),
    updatedBy: discordId("updated_by"),
  },
  (t) => [index("ix_ems_prices_category").on(t.categoryId, t.sort)],
);

/**
 * Ранг сотрудника EMS (1–16) — хранится на сайте: в нике и ролях Discord его нет. Нет строки — ранг
 * не выдан. Меняют вручную после кадрового аудита, одобрение отчёта ранг не меняет.
 */
export const emsRanks = mysqlTable("ems_ranks", {
  discordId: discordId("discord_id").primaryKey(),
  rank: int("rank").notNull(),
  updatedAt: utc("updated_at").notNull(),
  updatedBy: discordId("updated_by"),
});

/** История рангов: кто, когда, с какого на какой, ссылка на кадровый аудит (при первой выдаче — пусто). */
export const emsRankHistory = mysqlTable(
  "ems_rank_history",
  {
    id: int("id").autoincrement().primaryKey(),
    discordId: discordId("discord_id").notNull(),
    rankFrom: int("rank_from"),
    rankTo: int("rank_to").notNull(),
    auditUrl: varchar("audit_url", { length: 500 }),
    at: utc("at").notNull(),
    by: discordId("by"),
  },
  (t) => [index("ix_ems_rank_history_member").on(t.discordId, t.id)],
);

/**
 * Лицензия парамедика (Б5). id — номер по порядку выдачи. Продление меняет expires_at этой же лицензии;
 * отзыв — revoked_*. Статус (действительна / истекла / отозвана) считается по датам.
 */
export const emsLicenses = mysqlTable(
  "ems_licenses",
  {
    id: int("id").autoincrement().primaryKey(),
    holderName: varchar("holder_name", { length: 64 }).notNull(),
    staticId: varchar("static_id", { length: 16 }).notNull(),
    /** Discord ID владельца, если известен: он сам скачивает лицензию. */
    holderId: discordId("holder_id"),
    note: varchar("note", { length: 500 }).notNull().default(""),
    issuedAt: utc("issued_at").notNull(),
    issuedBy: discordId("issued_by").notNull(),
    expiresAt: utc("expires_at").notNull(),
    revokedAt: utc("revoked_at"),
    revokedBy: discordId("revoked_by"),
    revokeReason: varchar("revoke_reason", { length: 500 }),
  },
  (t) => [index("ix_ems_licenses_static").on(t.staticId), index("ix_ems_licenses_holder").on(t.holderId)],
);

/** История лицензии: выдача, продления, отзыв — кто и когда, до какого срока. */
export const emsLicenseEvents = mysqlTable(
  "ems_license_events",
  {
    id: int("id").autoincrement().primaryKey(),
    licenseId: int("license_id").notNull(),
    action: varchar("action", { length: 8 }).notNull(),
    at: utc("at").notNull(),
    by: discordId("by").notNull(),
    expiresAt: utc("expires_at"),
    comment: varchar("comment", { length: 500 }),
  },
  (t) => [index("ix_ems_license_events_license").on(t.licenseId, t.id)],
);

/**
 * Документ EMS (Б3). status: draft — видит только автор; published — в реестре. version — номер текущей
 * версии файла; прежние версии остаются (ветка редакций). deleted_at — удалён руководством.
 */
export const emsDocs = mysqlTable(
  "ems_docs",
  {
    id: int("id").autoincrement().primaryKey(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description").notNull(),
    category: varchar("category", { length: 64 }).notNull().default(""),
    authorId: discordId("author_id").notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    version: int("version").notNull().default(0),
    publishedAt: utc("published_at"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
    deletedAt: utc("deleted_at"),
  },
  (t) => [
    index("ix_ems_docs_status").on(t.status, t.publishedAt),
    index("ix_ems_docs_author").on(t.authorId, t.updatedAt),
  ],
);

/** Версии файла документа: каждая загрузка — новая строка, старые не меняются. */
export const emsDocVersions = mysqlTable(
  "ems_doc_versions",
  {
    docId: int("doc_id").notNull(),
    version: int("version").notNull(),
    fileKey: varchar("file_key", { length: 64 }).notNull(),
    fileName: varchar("file_name", { length: 200 }).notNull(),
    mime: varchar("mime", { length: 128 }).notNull(),
    size: int("size").notNull(),
    note: varchar("note", { length: 500 }).notNull().default(""),
    createdAt: utc("created_at").notNull(),
    createdBy: discordId("created_by").notNull(),
  },
  (t) => [primaryKey({ name: "ems_doc_versions_pk", columns: [t.docId, t.version] })],
);

/**
 * Шаблон документа А4 (№92). items — JSON `TemplateItem[]` (@shelby/core/site). Сохранение с устаревшей
 * version — конфликт. deleted_at — удалён.
 */
export const emsDocTemplates = mysqlTable("ems_doc_templates", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 200 }).notNull(),
  items: mediumtext("items").notNull(),
  version: int("version").notNull().default(1),
  createdAt: utc("created_at").notNull(),
  updatedAt: utc("updated_at").notNull(),
  updatedBy: discordId("updated_by").notNull(),
  deletedAt: utc("deleted_at"),
});

/**
 * Статья базы знаний (В5, Г6). Текст — разметка `parseKbBody` (@shelby/core/site). version растёт с каждой
 * правкой: сохранение с устаревшей версией — конфликт. deleted_at — удалена.
 */
export const emsKbArticles = mysqlTable(
  "ems_kb_articles",
  {
    id: int("id").autoincrement().primaryKey(),
    title: varchar("title", { length: 200 }).notNull(),
    summary: varchar("summary", { length: 500 }).notNull().default(""),
    category: varchar("category", { length: 64 }).notNull().default(""),
    body: mediumtext("body").notNull(),
    coverKey: varchar("cover_key", { length: 128 }),
    version: int("version").notNull().default(1),
    authorId: discordId("author_id").notNull(),
    updatedBy: discordId("updated_by").notNull(),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
    deletedAt: utc("deleted_at"),
  },
  (t) => [index("ix_ems_kb_articles_updated").on(t.deletedAt, t.updatedAt)],
);

/** Разделы статьи: `ems` — общая база, PM/IN/DI/PSID/HAD — базы отделов. Одна статья — несколько разделов. */
export const emsKbSections = mysqlTable(
  "ems_kb_sections",
  {
    articleId: int("article_id").notNull(),
    section: varchar("section", { length: 8 }).notNull(),
  },
  (t) => [
    primaryKey({ name: "ems_kb_sections_pk", columns: [t.articleId, t.section] }),
    index("ix_ems_kb_sections_section").on(t.section),
  ],
);

/** Связанные статьи: в порядке, который выбрал автор. */
export const emsKbRelated = mysqlTable(
  "ems_kb_related",
  {
    articleId: int("article_id").notNull(),
    relatedId: int("related_id").notNull(),
    position: int("position").notNull(),
  },
  (t) => [primaryKey({ name: "ems_kb_related_pk", columns: [t.articleId, t.relatedId] })],
);

/** Личные настройки интерфейса сайта: значение — JSON (без Discord ID внутри). */
export const siteUserPrefs = mysqlTable(
  "site_user_prefs",
  {
    discordId: discordId("discord_id").notNull(),
    key: varchar("key", { length: 64 }).notNull(),
    value: text("value").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [primaryKey({ name: "site_user_prefs_pk", columns: [t.discordId, t.key] })],
);

/** Оценка доказательства заявки (Д4): 👍 up / 👎 down. item — ключ файла или `link:<вопрос>:<номер>`. */
export const emsSubmissionRatings = mysqlTable(
  "ems_submission_ratings",
  {
    submissionId: bigint("submission_id", { mode: "number" }).notNull(),
    item: varchar("item", { length: 200 }).notNull(),
    verdict: varchar("verdict", { length: 4 }).notNull(),
    /** Ссылка или архив: сколько действий засчитано (решено 2026-12-09); у отдельного файла — null. */
    count: int("count"),
    reviewerId: discordId("reviewer_id").notNull(),
    at: utc("at").notNull(),
  },
  (t) => [primaryKey({ name: "ems_submission_ratings_pk", columns: [t.submissionId, t.item] })],
);

/** История оценок: кто, когда и почему поставил или поменял оценку. */
export const emsSubmissionRatingEvents = mysqlTable(
  "ems_submission_rating_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    submissionId: bigint("submission_id", { mode: "number" }).notNull(),
    item: varchar("item", { length: 200 }).notNull(),
    verdict: varchar("verdict", { length: 4 }).notNull(),
    previous: varchar("previous", { length: 4 }),
    /** Число действий ссылки или архива после этой оценки. */
    count: int("count"),
    reason: varchar("reason", { length: 300 }),
    actorId: discordId("actor_id").notNull(),
    at: utc("at").notNull(),
  },
  (t) => [index("ix_ems_submission_rating_events_submission").on(t.submissionId, t.id)],
);

/**
 * Ж4 «Нормативы»: каждая правка — новая версия набора. scope — отдел или "" (общие и High Staff);
 * data — JSON `Norms` из `@shelby/core/site` (`norms.ts`).
 */
export const emsNorms = mysqlTable(
  "ems_norms",
  {
    id: int("id").autoincrement().primaryKey(),
    scope: varchar("scope", { length: 8 }).notNull(),
    version: int("version").notNull(),
    data: mediumtext("data").notNull(),
    authorId: discordId("author_id").notNull(),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [unique("uq_ems_norms_version").on(t.scope, t.version)],
);

/**
 * §9.6 «Журнал служебных действий» (`performed_action`): проверки отчётов и заявок, смены ранга и т. д.
 * Одно действие — один уникальный объект (`object_key`): повторный клик или исправление своего решения
 * нового действия не дают; решение по доработанной заявке — новый круг, новое действие. Отменённое
 * (решение изменил старший) не удаляется, а помечается.
 */
export const emsActions = mysqlTable(
  "ems_actions",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    actorId: discordId("actor_id").notNull(),
    kind: varchar("kind", { length: 32 }).notNull(),
    objectKey: varchar("object_key", { length: 64 }).notNull(),
    result: varchar("result", { length: 16 }).notNull(),
    subjectId: discordId("subject_id"),
    department: varchar("department", { length: 8 }).notNull().default(""),
    summary: varchar("summary", { length: 300 }).notNull(),
    link: varchar("link", { length: 300 }),
    at: utc("at").notNull(),
    cancelledAt: utc("cancelled_at"),
    cancelledBy: discordId("cancelled_by"),
    cancelReason: varchar("cancel_reason", { length: 1000 }),
  },
  (t) => [
    unique("uq_ems_actions_object").on(t.actorId, t.kind, t.objectKey),
    index("ix_ems_actions_actor_at").on(t.actorId, t.at),
    index("ix_ems_actions_object").on(t.objectKey),
  ],
);

/**
 * Г5а «Взыскания» (§10.2): проект на одобрении, действующее, отработанное, аннулированное — одна запись,
 * переходы — UPDATE с условием на статус. Ступень (step/step_limit), итог на пределе (final) и срок
 * отработки (due_at) считаются при вступлении в силу. subject_id — null, если сотрудника ввели вручную.
 */
export const emsPunishments = mysqlTable(
  "ems_punishments",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    subjectId: discordId("subject_id"),
    subjectName: varchar("subject_name", { length: 100 }).notNull(),
    staticId: varchar("static_id", { length: 16 }),
    department: varchar("department", { length: 8 }).notNull().default(""),
    track: varchar("track", { length: 8 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    articleId: int("article_id"),
    articleNumber: varchar("article_number", { length: 16 }).notNull().default(""),
    reason: text("reason").notNull(),
    evidence: mediumtext("evidence").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    authorId: discordId("author_id").notNull(),
    decidedBy: discordId("decided_by"),
    decidedAt: utc("decided_at"),
    decisionComment: varchar("decision_comment", { length: 1000 }),
    activatedAt: utc("activated_at"),
    step: int("step"),
    stepLimit: int("step_limit"),
    final: boolean("final").notNull().default(false),
    dueAt: utc("due_at"),
    overdueAt: utc("overdue_at"),
    closedAt: utc("closed_at"),
    closedBy: discordId("closed_by"),
    closeComment: varchar("close_comment", { length: 1000 }),
    rulesVersion: int("rules_version"),
    /** Массовое взыскание: один ключ на операцию, сотрудник в ней — один раз. */
    batchKey: varchar("batch_key", { length: 32 }),
    /** Проект за неявку на брифинг (№119): одобряет любой старший состав HAD и руководство. */
    briefingId: bigint("briefing_id", { mode: "number" }),
    /** Проект выговора по проверке на прогулы: одобряют Dep Head, Head, куратор HAD и руководство. */
    truancyCheckId: bigint("truancy_check_id", { mode: "number" }),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_ems_punishments_subject").on(t.subjectId, t.status),
    index("ix_ems_punishments_truancy").on(t.truancyCheckId),
    index("ix_ems_punishments_status").on(t.status, t.id),
    index("ix_ems_punishments_due").on(t.status, t.dueAt),
    unique("uq_ems_punishments_batch").on(t.batchKey, t.subjectId),
  ],
);

/** История взыскания: каждый переход, кто, когда, комментарий; data — прежние поля при исправлении. */
export const emsPunishmentEvents = mysqlTable(
  "ems_punishment_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    punishmentId: bigint("punishment_id", { mode: "number" }).notNull(),
    at: utc("at").notNull(),
    actorId: discordId("actor_id"),
    action: varchar("action", { length: 32 }).notNull(),
    fromStatus: varchar("from_status", { length: 16 }),
    toStatus: varchar("to_status", { length: 16 }),
    comment: varchar("comment", { length: 1000 }),
    data: mediumtext("data"),
  },
  (t) => [index("ix_ems_punishment_events_punishment").on(t.punishmentId, t.id)],
);

/**
 * Отработка и обжалование (В7): подаёт сам сотрудник, рассматривает HighStaff HAD (обжалование — не автор
 * взыскания). pending_key = «<взыскание>:<вид>» пока на рассмотрении: второе такое же не подать.
 */
export const emsPunishmentRequests = mysqlTable(
  "ems_punishment_requests",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    punishmentId: bigint("punishment_id", { mode: "number" }).notNull(),
    kind: varchar("kind", { length: 8 }).notNull(),
    authorId: discordId("author_id").notNull(),
    body: text("body").notNull(),
    evidence: mediumtext("evidence").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    pendingKey: varchar("pending_key", { length: 32 }),
    reviewerId: discordId("reviewer_id"),
    decidedAt: utc("decided_at"),
    comment: varchar("comment", { length: 1000 }),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [
    index("ix_ems_punishment_requests_punishment").on(t.punishmentId, t.id),
    index("ix_ems_punishment_requests_status").on(t.status, t.id),
    unique("uq_ems_punishment_requests_pending").on(t.pendingKey),
  ],
);

/**
 * Г5б/В8 «Отсутствия» (§10.3): перерыв, IC- и OOC-отпуск — одна запись. Перерыв одобрен сразу (HAD может
 * отклонить), отпуск — через рассмотрение; отпуск HighStaff — куратор, потом CD/DCD (ems_absence_approvals).
 * «Завершено» не хранится: одобренное, у которого прошло ends_at. pending_ends_at — запрошенное продление
 * отпуска до решения; original_ends_at — окончание до досрочного завершения или продления.
 */
export const emsAbsences = mysqlTable(
  "ems_absences",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    subjectId: discordId("subject_id").notNull(),
    subjectName: varchar("subject_name", { length: 100 }).notNull(),
    staticId: varchar("static_id", { length: 16 }),
    department: varchar("department", { length: 8 }).notNull().default(""),
    rank: int("rank"),
    highStaff: boolean("high_staff").notNull().default(false),
    kind: varchar("kind", { length: 8 }).notNull(),
    startsAt: utc("starts_at").notNull(),
    endsAt: utc("ends_at").notNull(),
    originalEndsAt: utc("original_ends_at"),
    pendingEndsAt: utc("pending_ends_at"),
    reason: text("reason").notNull(),
    evidence: mediumtext("evidence").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    decidedBy: discordId("decided_by"),
    decidedAt: utc("decided_at"),
    decisionComment: varchar("decision_comment", { length: 1000 }),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_ems_absences_subject").on(t.subjectId, t.status, t.startsAt),
    index("ix_ems_absences_status").on(t.status, t.endsAt),
    index("ix_ems_absences_starts").on(t.startsAt),
  ],
);

/** Согласования отпуска HighStaff: слот (curator/chief; had — до 2026-12-07) — один раз, человек — один раз. */
export const emsAbsenceApprovals = mysqlTable(
  "ems_absence_approvals",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    absenceId: bigint("absence_id", { mode: "number" }).notNull(),
    slot: varchar("slot", { length: 8 }).notNull(),
    actorId: discordId("actor_id").notNull(),
    at: utc("at").notNull(),
  },
  (t) => [
    unique("uq_ems_absence_approvals_slot").on(t.absenceId, t.slot),
    unique("uq_ems_absence_approvals_actor").on(t.absenceId, t.actorId),
  ],
);

/** История отсутствия: подача, решения, согласования, отмена, досрочное завершение, продление. */
export const emsAbsenceEvents = mysqlTable(
  "ems_absence_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    absenceId: bigint("absence_id", { mode: "number" }).notNull(),
    at: utc("at").notNull(),
    actorId: discordId("actor_id"),
    action: varchar("action", { length: 32 }).notNull(),
    fromStatus: varchar("from_status", { length: 16 }),
    toStatus: varchar("to_status", { length: 16 }),
    comment: varchar("comment", { length: 1000 }),
  },
  (t) => [index("ix_ems_absence_events_absence").on(t.absenceId, t.id)],
);

/**
 * Брифинг (№119): проводящий, отделы (через запятую), начало, место, с отчётом ли. status — approval (ждёт
 * согласования), scheduled (объявлен; «идёт» — после начала), ended, rejected, cancelled. При завершении —
 * Static ID на брифинге, в онлайне и не пришедших, скриншоты планшета и строя (JSON `{tablet, formation}`),
 * период отчёта и срок. С отчётом — запросы ems_work_requests с этим briefing_id; за неявку — проекты
 * ems_punishments с этим briefing_id. overrun_at — бот EMS сообщил руководству, что брифинг идёт дольше 40 минут.
 */
export const emsBriefings = mysqlTable(
  "ems_briefings",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    organizerId: discordId("organizer_id").notNull(),
    organizerName: varchar("organizer_name", { length: 100 }).notNull(),
    departments: varchar("departments", { length: 32 }).notNull(),
    startsAt: utc("starts_at").notNull(),
    location: varchar("location", { length: 200 }).notNull(),
    note: varchar("note", { length: 500 }).notNull().default(""),
    withReport: boolean("with_report").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    decidedBy: discordId("decided_by"),
    decidedAt: utc("decided_at"),
    decisionComment: varchar("decision_comment", { length: 1000 }),
    endedAt: utc("ended_at"),
    endedBy: discordId("ended_by"),
    present: text("present"),
    online: text("online"),
    absent: text("absent"),
    media: mediumtext("media").notNull(),
    periodFrom: utc("period_from"),
    periodTo: utc("period_to"),
    dueAt: utc("due_at"),
    overrunAt: utc("overrun_at"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_ems_briefings_status").on(t.status, t.startsAt),
    index("ix_ems_briefings_organizer").on(t.organizerId, t.startsAt),
  ],
);

/**
 * Проверка на прогулы | HAD: маршруты (номер и точки). Удалённый (deleted_at) не бронируется, история
 * проверок по нему остаётся.
 */
export const emsTruancyRoutes = mysqlTable(
  "ems_truancy_routes",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    number: int("number").notNull(),
    /** JSON — список точек. */
    points: text("points").notNull(),
    createdBy: discordId("created_by").notNull(),
    deletedAt: utc("deleted_at"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [index("ix_ems_truancy_routes_number").on(t.deletedAt, t.number)],
);

/**
 * Проверка маршрута: бронь → отчёт → решение. status: booked (ждёт, идёт или просрочена — по времени),
 * review, approved, rejected, cancelled. Номер и точки маршрута — копия: правка маршрута меняет их только
 * у броней и идущих проверок. finished_at — фактический конец (отчёт, но не позже 30 минут от начала);
 * verification — итог сверки Static за время проверки. posted_phase — что последним ушло в канал.
 */
export const emsTruancyChecks = mysqlTable(
  "ems_truancy_checks",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    routeId: bigint("route_id", { mode: "number" }).notNull(),
    routeNumber: int("route_number").notNull(),
    points: text("points").notNull(),
    authorId: discordId("author_id").notNull(),
    authorName: varchar("author_name", { length: 100 }).notNull(),
    authorStatic: varchar("author_static", { length: 16 }),
    startsAt: utc("starts_at").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    cancelledAt: utc("cancelled_at"),
    cancelledBy: discordId("cancelled_by"),
    finishedAt: utc("finished_at"),
    submittedAt: utc("submitted_at"),
    evidence: mediumtext("evidence"),
    statics: text("statics"),
    verification: mediumtext("verification"),
    comment: varchar("comment", { length: 1000 }).notNull().default(""),
    reviewerId: discordId("reviewer_id"),
    decidedAt: utc("decided_at"),
    rejectReason: varchar("reject_reason", { length: 1000 }),
    postedPhase: varchar("posted_phase", { length: 16 }),
    remindedAt: utc("reminded_at"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_ems_truancy_checks_status").on(t.status, t.startsAt),
    index("ix_ems_truancy_checks_author").on(t.authorId, t.startsAt),
    index("ix_ems_truancy_checks_route").on(t.routeId, t.startsAt),
  ],
);

/** История проверки на прогулы: бронь, отмена, отчёт и исправления (data — снимок), решения и их смена. */
export const emsTruancyEvents = mysqlTable(
  "ems_truancy_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    checkId: bigint("check_id", { mode: "number" }).notNull(),
    actorId: discordId("actor_id").notNull(),
    action: varchar("action", { length: 16 }).notNull(),
    toStatus: varchar("to_status", { length: 16 }),
    comment: varchar("comment", { length: 1000 }),
    data: mediumtext("data"),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [index("ix_ems_truancy_events_check").on(t.checkId, t.id)],
);

/**
 * Постоянные сообщения сайта в каналах Discord (ключ `postKey` сообщения очереди): бот отправляет первое и
 * запоминает его ID, следующие правят его. outbox_id — последнее применённое: запоздалый повтор старой
 * версии не затирает новую.
 */
export const emsDiscordPosts = mysqlTable("ems_discord_posts", {
  postKey: varchar("post_key", { length: 64 }).primaryKey(),
  channelId: discordId("channel_id").notNull(),
  messageId: discordId("message_id").notNull(),
  outboxId: bigint("outbox_id", { mode: "number" }).notNull(),
  updatedAt: utc("updated_at").notNull(),
});

/**
 * Запрос «проделанной работы» (Д6, Q18): инициатор просит у сотрудника отчёт за период; срок ответа
 * задаёт он. Просрочку (overdue_at) помечает бот EMS и уведомляет инициатора; взыскание само не выдаётся.
 */
export const emsWorkRequests = mysqlTable(
  "ems_work_requests",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    subjectId: discordId("subject_id").notNull(),
    subjectName: varchar("subject_name", { length: 100 }).notNull(),
    staticId: varchar("static_id", { length: 16 }),
    department: varchar("department", { length: 8 }).notNull().default(""),
    initiatorId: discordId("initiator_id").notNull(),
    initiatorName: varchar("initiator_name", { length: 100 }).notNull(),
    periodFrom: utc("period_from").notNull(),
    periodTo: utc("period_to").notNull(),
    note: varchar("note", { length: 1000 }).notNull().default(""),
    dueAt: utc("due_at").notNull(),
    /** Брифинг, после которого нужен отчёт; null — отдельный запрос. */
    briefingId: bigint("briefing_id", { mode: "number" }),
    /** open — ждёт ответа, answered — ответ дан (report_id), cancelled — отменён инициатором. */
    status: varchar("status", { length: 16 }).notNull(),
    reportId: bigint("report_id", { mode: "number" }),
    overdueAt: utc("overdue_at"),
    cancelledBy: discordId("cancelled_by"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_ems_work_requests_subject").on(t.subjectId, t.status),
    index("ix_ems_work_requests_briefing").on(t.briefingId),
    index("ix_ems_work_requests_due").on(t.status, t.dueAt),
    index("ix_ems_work_requests_initiator").on(t.initiatorId, t.createdAt),
  ],
);

/**
 * Отчёт о работе (Д6): после брифинга (организатор — сотрудник из списка) или ответ на запрос
 * (организатор — инициатор запроса). Бронь проверяющего — 30 минут, как у отчётов.
 */
export const emsWorkReports = mysqlTable(
  "ems_work_reports",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(),
    requestId: bigint("request_id", { mode: "number" }),
    authorId: discordId("author_id").notNull(),
    authorName: varchar("author_name", { length: 100 }).notNull(),
    staticId: varchar("static_id", { length: 16 }),
    department: varchar("department", { length: 8 }).notNull().default(""),
    rank: int("rank"),
    organizerId: discordId("organizer_id").notNull(),
    organizerName: varchar("organizer_name", { length: 100 }).notNull(),
    periodFrom: utc("period_from").notNull(),
    periodTo: utc("period_to").notNull(),
    work: text("work").notNull(),
    evidence: mediumtext("evidence").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    /** Ответ на запрос пришёл после срока. */
    late: boolean("late").notNull().default(false),
    /** Отчёт после брифинга (№119): «fa» — ПМП или «hospital:certs,pills,vaccines». */
    workType: varchar("work_type", { length: 32 }),
    takenBy: discordId("taken_by"),
    takenAt: utc("taken_at"),
    decidedBy: discordId("decided_by"),
    decidedAt: utc("decided_at"),
    decisionComment: varchar("decision_comment", { length: 1000 }),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    unique("uq_ems_work_reports_request").on(t.requestId),
    index("ix_ems_work_reports_status").on(t.kind, t.status, t.createdAt),
    index("ix_ems_work_reports_author").on(t.authorId, t.createdAt),
    index("ix_ems_work_reports_organizer").on(t.organizerId, t.status),
  ],
);

/**
 * Экзамены и лекции (Г1–Г4, этап 10). Отдел — чей экзамен (PM, PSID, IN; IN ведёт DI); экзамен — ключ
 * из настройки отдела и название на момент записи. Экзаменатор закрепляется, когда берёт в работу;
 * назначение — время и голосовой канал; результат — сдан / не сдан (у лекции — был / не был).
 * reminded_at — напоминание за 15 минут уже отправлено (его отправляет бот EMS).
 */
export const emsExams = mysqlTable(
  "ems_exams",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(),
    department: varchar("department", { length: 8 }).notNull(),
    examKey: varchar("exam_key", { length: 16 }).notNull(),
    examTitle: varchar("exam_title", { length: 100 }).notNull(),
    subjectId: discordId("subject_id").notNull(),
    subjectName: varchar("subject_name", { length: 100 }).notNull(),
    staticId: varchar("static_id", { length: 16 }),
    subjectDepartment: varchar("subject_department", { length: 8 }).notNull().default(""),
    rank: int("rank"),
    note: varchar("note", { length: 500 }).notNull().default(""),
    status: varchar("status", { length: 16 }).notNull(),
    examinerId: discordId("examiner_id"),
    examinerName: varchar("examiner_name", { length: 100 }),
    takenAt: utc("taken_at"),
    scheduledAt: utc("scheduled_at"),
    channelId: discordId("channel_id"),
    channelName: varchar("channel_name", { length: 100 }),
    remindedAt: utc("reminded_at"),
    resultAt: utc("result_at"),
    resultComment: varchar("result_comment", { length: 1000 }),
    evidence: mediumtext("evidence"),
    cancelledBy: discordId("cancelled_by"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_ems_exams_status").on(t.department, t.status, t.createdAt),
    index("ix_ems_exams_subject").on(t.subjectId, t.createdAt),
    index("ix_ems_exams_examiner").on(t.examinerId, t.status),
    index("ix_ems_exams_scheduled").on(t.status, t.scheduledAt),
  ],
);

/**
 * Недельный график проверок PSID (Г4, Q10): проверка повторяется каждую неделю, пока её не изменят
 * или не удалят (deleted_at). День недели 1–7 (пн–вс), минута — от 00:00 МСК.
 */
export const emsPsidSlots = mysqlTable(
  "ems_psid_slots",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    weekday: int("weekday").notNull(),
    minute: int("minute").notNull(),
    faction: varchar("faction", { length: 16 }).notNull(),
    responsibleId: discordId("responsible_id").notNull(),
    responsibleName: varchar("responsible_name", { length: 100 }).notNull(),
    note: varchar("note", { length: 300 }).notNull().default(""),
    createdBy: discordId("created_by").notNull(),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
    deletedAt: utc("deleted_at"),
  },
  (t) => [index("ix_ems_psid_slots_day").on(t.deletedAt, t.weekday, t.minute)],
);

/** Результат проверки PSID: один на слот и раз (occurs_at); фракция и ответственный — на момент проверки. */
export const emsPsidChecks = mysqlTable(
  "ems_psid_checks",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    slotId: bigint("slot_id", { mode: "number" }).notNull(),
    occursAt: utc("occurs_at").notNull(),
    faction: varchar("faction", { length: 16 }).notNull(),
    responsibleId: discordId("responsible_id").notNull(),
    responsibleName: varchar("responsible_name", { length: 100 }).notNull(),
    conducted: boolean("conducted").notNull(),
    participants: text("participants").notNull(),
    evidence: mediumtext("evidence"),
    comment: varchar("comment", { length: 1000 }).notNull().default(""),
    authorId: discordId("author_id").notNull(),
    authorName: varchar("author_name", { length: 100 }).notNull(),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [
    unique("uq_ems_psid_checks_slot").on(t.slotId, t.occursAt),
    index("ix_ems_psid_checks_time").on(t.occursAt),
  ],
);

/**
 * Дежурства (Д9): сотрудник сам начинает и завершает. open_user_id = user_id, пока дежурство идёт
 * (уникальный ключ: одно открытое у человека), после завершения — NULL. auto_closed — закрыл бот по сроку.
 */
export const emsDuties = mysqlTable(
  "ems_duties",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    userId: discordId("user_id").notNull(),
    userName: varchar("user_name", { length: 100 }).notNull(),
    department: varchar("department", { length: 8 }).notNull().default(""),
    hospital: varchar("hospital", { length: 16 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    startedAt: utc("started_at").notNull(),
    endedAt: utc("ended_at"),
    openUserId: discordId("open_user_id"),
    autoClosed: boolean("auto_closed").notNull().default(false),
    editedBy: discordId("edited_by"),
    editedAt: utc("edited_at"),
    editReason: varchar("edit_reason", { length: 500 }),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [
    unique("uq_ems_duties_open").on(t.openUserId),
    index("ix_ems_duties_user").on(t.userId, t.startedAt),
    index("ix_ems_duties_time").on(t.startedAt),
  ],
);

/**
 * Квалификации (Д10): выдача и отзыв. active_user_id = user_id, пока квалификация действует (уникально
 * с видом: одна действующая у человека), после отзыва — NULL.
 */
export const emsQualifications = mysqlTable(
  "ems_qualifications",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    qualification: varchar("qualification", { length: 16 }).notNull(),
    userId: discordId("user_id").notNull(),
    userName: varchar("user_name", { length: 100 }).notNull(),
    activeUserId: discordId("active_user_id"),
    link: varchar("link", { length: 300 }).notNull().default(""),
    comment: varchar("comment", { length: 500 }).notNull().default(""),
    grantedBy: discordId("granted_by").notNull(),
    grantedAt: utc("granted_at").notNull(),
    revokedBy: discordId("revoked_by"),
    revokedAt: utc("revoked_at"),
    revokeReason: varchar("revoke_reason", { length: 500 }),
  },
  (t) => [
    unique("uq_ems_qualifications_active").on(t.qualification, t.activeUserId),
    index("ix_ems_qualifications_user").on(t.userId, t.grantedAt),
  ],
);

/**
 * Д5: исполненные кадровые действия — перевод и перевод из EMS (по одобренной заявке, одна запись на
 * заявку), назначение и снятие должности — со ссылкой на кадровый аудит.
 */
export const emsStaffEvents = mysqlTable(
  "ems_staff_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(),
    userId: discordId("user_id").notNull(),
    userName: varchar("user_name", { length: 100 }).notNull(),
    departmentFrom: varchar("department_from", { length: 8 }).notNull().default(""),
    departmentTo: varchar("department_to", { length: 8 }).notNull().default(""),
    position: varchar("position", { length: 16 }),
    submissionId: bigint("submission_id", { mode: "number" }),
    auditLink: varchar("audit_link", { length: 500 }).notNull(),
    note: varchar("note", { length: 500 }).notNull().default(""),
    actorId: discordId("actor_id").notNull(),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [
    unique("uq_ems_staff_events_submission").on(t.submissionId),
    index("ix_ems_staff_events_user").on(t.userId, t.createdAt),
    index("ix_ems_staff_events_time").on(t.createdAt),
  ],
);

/** Вакансии (В2): открывает старший состав по должности (№89); сами по сроку не закрываются. */
export const emsVacancies = mysqlTable(
  "ems_vacancies",
  {
    id: int("id").autoincrement().primaryKey(),
    department: varchar("department", { length: 8 }).notNull(),
    title: varchar("title", { length: 100 }).notNull(),
    description: text("description").notNull(),
    createdBy: discordId("created_by").notNull(),
    createdAt: utc("created_at").notNull(),
    closedBy: discordId("closed_by"),
    closedAt: utc("closed_at"),
  },
  (t) => [index("ix_ems_vacancies_open").on(t.closedAt, t.department)],
);

/**
 * Общий календарь А2: события, созданные людьми. scope — personal (только автор), department (отдел
 * `department`), ems (все сотрудники), open (и гости сайта). status — published, pending (ждёт
 * согласования HighStaff отдела или руководства), rejected, cancelled. Повтор — каждую неделю до
 * repeat_until (включительно) или без конца. Автоматические события (недельники, PSID, отпуска…) здесь
 * не хранятся — сайт собирает их из своих таблиц.
 */
export const siteCalendarEvents = mysqlTable(
  "site_calendar_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    title: varchar("title", { length: 100 }).notNull(),
    description: text("description").notNull(),
    location: varchar("location", { length: 100 }).notNull().default(""),
    startsAt: utc("starts_at").notNull(),
    endsAt: utc("ends_at").notNull(),
    repeatWeekly: boolean("repeat_weekly").notNull().default(false),
    repeatUntil: utc("repeat_until"),
    scope: varchar("scope", { length: 16 }).notNull(),
    department: varchar("department", { length: 8 }).notNull().default(""),
    status: varchar("status", { length: 16 }).notNull(),
    authorId: discordId("author_id").notNull(),
    authorName: varchar("author_name", { length: 100 }).notNull(),
    decidedBy: discordId("decided_by"),
    decidedAt: utc("decided_at"),
    decisionComment: varchar("decision_comment", { length: 500 }),
    cancelledBy: discordId("cancelled_by"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_site_calendar_events_time").on(t.status, t.startsAt),
    index("ix_site_calendar_events_author").on(t.authorId, t.status),
  ],
);

/** «Пойду» на событие календаря: один раз на человека. */
export const siteCalendarRsvps = mysqlTable(
  "site_calendar_rsvps",
  {
    eventId: bigint("event_id", { mode: "number" }).notNull(),
    userId: discordId("user_id").notNull(),
    userName: varchar("user_name", { length: 100 }).notNull(),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "site_calendar_rsvps_pk", columns: [t.eventId, t.userId] }),
    index("ix_site_calendar_rsvps_user").on(t.userId),
  ],
);

/** Напоминание о событии календаря: за сколько минут до каждого раза; ставит сам человек. */
export const siteCalendarReminders = mysqlTable(
  "site_calendar_reminders",
  {
    eventId: bigint("event_id", { mode: "number" }).notNull(),
    userId: discordId("user_id").notNull(),
    minutes: int("minutes").notNull(),
  },
  (t) => [
    primaryKey({ name: "site_calendar_reminders_pk", columns: [t.eventId, t.userId, t.minutes] }),
    index("ix_site_calendar_reminders_user").on(t.userId),
  ],
);

/**
 * Д7: премии недели (week_key — понедельник МСК «ГГГГ-ММ-ДД»). places — места по отделам (JSON),
 * status — draft или approved; при утверждении lines — снимок итогового списка (JSON), чтобы он не
 * менялся, если потом поменяются рейтинг, роли или ранги.
 */
export const emsPremiumWeeks = mysqlTable("ems_premium_weeks", {
  weekKey: varchar("week_key", { length: 10 }).primaryKey(),
  places: text("places").notNull(),
  status: varchar("status", { length: 16 }).notNull(),
  lines: mediumtext("lines"),
  updatedBy: discordId("updated_by").notNull(),
  updatedAt: utc("updated_at").notNull(),
  approvedBy: discordId("approved_by"),
  approvedAt: utc("approved_at"),
});

/** Д7: ручное исключение из премий недели — добавить или убрать человека, с причиной. */
export const emsPremiumOverrides = mysqlTable(
  "ems_premium_overrides",
  {
    weekKey: varchar("week_key", { length: 10 }).notNull(),
    userId: discordId("user_id").notNull(),
    action: varchar("action", { length: 8 }).notNull(),
    reason: varchar("reason", { length: 300 }).notNull(),
    actorId: discordId("actor_id").notNull(),
    createdAt: utc("created_at").notNull(),
  },
  (t) => [primaryKey({ name: "ems_premium_overrides_pk", columns: [t.weekKey, t.userId] })],
);

/**
 * Д7: с какой даты считать полные недели во фракции, если руководство задало вручную (иначе — дата входа
 * на сервер EMS). Дальше +1 каждую неделю — сама.
 */
export const emsServiceSince = mysqlTable("ems_service_since", {
  discordId: discordId("discord_id").primaryKey(),
  since: utc("since").notNull(),
  setBy: discordId("set_by").notNull(),
  updatedAt: utc("updated_at").notNull(),
});

/** В6: победитель недели отдела на доске почёта — один на неделю и отдел; выбирает куратор. */
export const emsHonor = mysqlTable(
  "ems_honor",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    weekKey: varchar("week_key", { length: 10 }).notNull(),
    department: varchar("department", { length: 8 }).notNull(),
    userId: discordId("user_id").notNull(),
    userName: varchar("user_name", { length: 100 }).notNull(),
    staticId: varchar("static_id", { length: 16 }),
    photo: varchar("photo", { length: 200 }),
    description: varchar("description", { length: 300 }).notNull(),
    chosenBy: discordId("chosen_by").notNull(),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    unique("uq_ems_honor_week").on(t.weekKey, t.department),
    index("ix_ems_honor_department").on(t.department, t.weekKey),
  ],
);

/**
 * Замечания тестеров и пользователей (А3 «Помощь», кнопка в Header): вид bug | fix | idea, страница, текст,
 * скриншоты (JSON-список ключей `forms/…` из ems_media). Статус new | in_progress | done | wontfix,
 * ответ автору — reply. Разбирает техадминистратор на /admin/feedback.
 */
export const siteFeedback = mysqlTable(
  "site_feedback",
  {
    id: id(),
    authorId: discordId("author_id").notNull(),
    authorName: varchar("author_name", { length: 100 }).notNull(),
    kind: varchar("kind", { length: 8 }).notNull(),
    page: varchar("page", { length: 255 }).notNull(),
    text: text("text").notNull(),
    files: text("files").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    reply: text("reply"),
    handledBy: discordId("handled_by"),
    createdAt: utc("created_at").notNull(),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [
    index("ix_site_feedback_status").on(t.status, t.createdAt),
    index("ix_site_feedback_author").on(t.authorId, t.createdAt),
  ],
);

// ---------------- Семья на сайте (FAMQ, этап 13) ----------------
// Кэш сервера семьи ведёт бот семьи (apps/bot-shelby, модуль site), как бот EMS — ems_*. Время — DATETIME(3) UTC.

/** Участники сервера семьи (кэш бота семьи): по нему сайт решает, кто в семье и в руководстве. Ушедших не удаляем. */
export const familyMembers = mysqlTable(
  "family_members",
  {
    discordId: discordId("discord_id").primaryKey(),
    username: varchar("username", { length: 64 }).notNull(),
    globalName: varchar("global_name", { length: 64 }),
    /** Ник на сервере семьи; null — не задан. */
    serverNick: varchar("server_nick", { length: 64 }),
    avatarUrl: varchar("avatar_url", { length: 255 }),
    joinedAt: utc("joined_at"),
    /** Ушёл с сервера; null — на сервере. */
    leftAt: utc("left_at"),
    updatedAt: utc("updated_at").notNull(),
  },
  (t) => [index("idx_family_members_left").on(t.leftAt)],
);

/** Роли участника на сервере семьи (кэш бота семьи). */
export const familyMemberRoles = mysqlTable(
  "family_member_roles",
  {
    discordId: discordId("discord_id").notNull(),
    roleId: discordId("role_id").notNull(),
  },
  (t) => [
    primaryKey({ name: "pk_family_member_roles", columns: [t.discordId, t.roleId] }),
    index("idx_family_member_roles_role").on(t.roleId),
    foreignKey({
      name: "fk_family_member_roles_member",
      columns: [t.discordId],
      foreignColumns: [familyMembers.discordId],
    }).onDelete("cascade"),
  ],
);

/** Роли сервера семьи (кэш бота семьи): выбор роли в настройках бота на сайте. */
export const familyRoles = mysqlTable("family_roles", {
  roleId: discordId("role_id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  color: int("color").notNull().default(0),
  position: int("position").notNull().default(0),
  /** Роль бота или интеграции: её нельзя выдать вручную. */
  managed: boolean("managed").notNull().default(false),
  /** Бот семьи может её выдать: не managed и ниже его высшей роли. */
  assignable: boolean("assignable").notNull().default(false),
  deletedAt: utc("deleted_at"),
  updatedAt: utc("updated_at").notNull(),
});

/** Каналы сервера семьи (кэш бота семьи): текстовые, объявлений, форумы — для настроек бота на сайте. */
export const familyChannels = mysqlTable("family_channels", {
  channelId: discordId("channel_id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  /** Тип канала Discord: 0 текстовый, 5 объявлений, 15 форум. */
  type: int("type").notNull().default(0),
  position: int("position").notNull().default(0),
  parentName: varchar("parent_name", { length: 100 }),
  deletedAt: utc("deleted_at"),
  updatedAt: utc("updated_at").notNull(),
});

/**
 * Задания сайта боту семьи: настройку поменяли на сайте — бот пишет её в лог (и лог-канал) и делает то же,
 * что после правки в /настройки (обновить состав, список ЧС, поздравления). kind — `settings`,
 * payload — JSON `FamilyBotJob`. status: pending → done | failed. Транзитная: в снимок бэкапа не попадает.
 */
export const familyBotJobs = mysqlTable(
  "family_bot_jobs",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(),
    payload: text("payload").notNull(),
    actorId: discordId("actor_id"),
    status: varchar("status", { length: 8 }).notNull().default("pending"),
    attempts: int("attempts").notNull().default(0),
    lastError: varchar("last_error", { length: 500 }),
    /** Отчёт бота о выполнении (строки через перевод строки): у заданий панелей — итог по каждой. */
    result: text("result"),
    createdAt: utc("created_at").notNull(),
    doneAt: utc("done_at"),
  },
  (t) => [index("ix_family_bot_jobs_status").on(t.status, t.id)],
);

/**
 * Реестр панелей бота семьи для сайта (вкладка «Панели Discord»): бот переписывает его целиком после
 * проверки, публикации и пересборки. Одна строка — одно место панели (у панели может быть несколько мест
 * или ни одного). state: ok | missing (сообщение удалено) | none (не опубликована) | noperm | error.
 * preview — JSON сообщения панели (текст, эмбеды, кнопки) для примера на сайте. Кэш: в бэкап не попадает.
 */
export const familyPanels = mysqlTable(
  "family_panels",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    kind: varchar("kind", { length: 24 }).notNull(),
    channelId: discordId("channel_id"),
    messageId: discordId("message_id"),
    /** Ссылка на сообщение (сервер семьи сайт не знает). */
    url: varchar("url", { length: 200 }),
    state: varchar("state", { length: 8 }).notNull(),
    detail: varchar("detail", { length: 500 }),
    preview: text("preview"),
    checkedAt: utc("checked_at").notNull(),
  },
  (t) => [index("ix_family_panels_kind").on(t.kind)],
);
