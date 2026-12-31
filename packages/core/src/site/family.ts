/**
 * Семья на сайте (FAMQ, этап 13): кто в семье и в руководстве, и настройки бота семьи (Е7).
 *
 * Решено 2026-12-09: участник семьи — у кого на сервере семьи семейная роль (`family_role_id`), руководство —
 * роли из `management_role_ids`, как у `/настройки` в боте. Сервер семьи сайт знает по кэшу, который ведёт
 * бот семьи (`family_members`). Право Discord «Администратор» бот тоже считает руководством, но в кэше
 * его нет: на сайте руководство — только по ролям.
 *
 * Настройки бота меняются на сайте в тех же ключах `settings` и с теми же проверками, что в `/настройки`.
 * Что бот должен сделать после правки (обновить состав, список ЧС, поздравления) — `effects` поля: сайт ставит
 * задание в `family_bot_jobs`, бот его выполняет и пишет изменение в лог.
 */
import { DEFAULT_BIRTHDAY_TEXT, DEFAULT_BIRTHDAY_TIME, parseTime } from "../birthdays";
import {
  DEFAULT_TEMP_VOICE_NAME,
  DEFAULT_WELCOME_DM,
  FACTIONS,
  LOG_CATEGORIES,
  LOG_ACTION_LABELS,
  LOG_CATEGORY_LABELS,
  LOG_NO_FALLBACK,
} from "../config";
import {
  describeValue,
  FieldError,
  parseField,
  type SettingName,
  settingsFromRaw,
  SPECS,
} from "../contracts/settings";
import {
  fileName as payoutFileName,
  LINE_PLACEHOLDERS,
  NAME_PLACEHOLDERS,
  render as renderTemplate,
  unknownPlaceholders,
} from "../contracts/payout";
import { logChannelKey } from "../keys";
import { LOG_EVENTS } from "../audit";
import { type BlackjackSettings, DEFAULT_BLACKJACK, MAX_TABLE_PLAYERS } from "../blackjack";
import { DEFAULT_SERVER_TIMEZONE, isTimezone, WEEKDAY_LABELS } from "../reminders";
import {
  AUTOMOD_FILTERS,
  AUTOMOD_SPECS,
  type AutomodFilter,
  automodConfig,
  checkAutomodConfig,
  checkLadder,
  LADDER_ACTION_LABELS,
  LADDER_AFTER_LABELS,
  parseLadder,
} from "../automod";
import {
  isNotifyKind,
  NOTIFY_KINDS,
  NOTIFY_SPECS,
  NOTIFY_TEXT_MAX,
  NOTIFY_TITLE_MAX,
  notifyTemplate,
  type NotifyKind,
  unknownNotifyVars,
} from "../notify";
import { pyStr } from "../pyjson";
import { MAX_TIMEOUT_MINUTES, parseWords } from "../wordfilter";
import { Setting } from "../keys";
import { MAX_COOLDOWN_MINUTES } from "../recruits";
import { parseDigits, pyStrip } from "../validators";

// ---------------- Ранги и доступ ----------------

/** Ранги семьи сверху вниз: ключ в `roster_roles`, название, эмодзи. Тот же список у состава в боте. */
export const FAMILY_RANKS: readonly (readonly [key: string, title: string, emoji: string])[] = [
  ["leader", "Leader", "👑"],
  ["first_lady", "First Lady", "💎"],
  ["dep_leaders", "Dep Leaders", "⭐"],
  ["assistant_leaders", "Assistant Leaders", "🛡️"],
  ["recruits", "Recruits", "📋"],
  ["trusted", "Trusted Members", "🤝"],
  ["mains", "Mains", "🔹"],
  ["fresh", "Fresh Faces", "🌱"],
];

export const FAMILY_RANK_TITLE: Readonly<Record<string, string>> = Object.fromEntries(
  FAMILY_RANKS.map(([key, title]) => [key, title]),
);

/** Ранг одного человека (№112): «Dep. Leader», а не «Dep Leaders» — заголовок группы. */
export const FAMILY_RANK_PERSON: Readonly<Record<string, string>> = {
  leader: "Leader",
  first_lady: "First Lady",
  dep_leaders: "Dep. Leader",
  assistant_leaders: "Assistant Leader",
  recruits: "Recruit",
  trusted: "Trusted Member",
  mains: "Main",
  fresh: "Fresh Face",
};

/** Кто человек для семьи. */
export interface FamilyActor {
  /** Участник семьи: семейная роль на сервере семьи (или руководство). */
  member: boolean;
  /** Руководство семьи (`management_role_ids`). */
  lead: boolean;
  /**
   * Администратор веб-панели бота: доверенная роль (`site_admin_role_ids`) или человек из списка
   * (`site_admin_user_ids`). Оба списка пусты — руководство семьи. Должность сама доступа не даёт.
   */
  botAdmin: boolean;
}

export const NO_FAMILY: FamilyActor = { member: false, lead: false, botAdmin: false };

export function resolveFamilyActor(input: {
  /** Роли на сервере семьи; не на сервере — пусто. */
  roleIds: readonly string[];
  familyRoleId: string | null;
  managementRoleIds: ReadonlySet<string>;
  /** Кто это; нужен для списка доверенных администраторов. */
  discordId?: string | null;
  adminRoleIds?: ReadonlySet<string>;
  adminUserIds?: ReadonlySet<string>;
}): FamilyActor {
  const roles = new Set(input.roleIds);
  const lead = [...input.managementRoleIds].some((r) => roles.has(r));
  const member = lead || (input.familyRoleId !== null && roles.has(input.familyRoleId));
  const adminRoles = input.adminRoleIds ?? new Set<string>();
  const adminUsers = input.adminUserIds ?? new Set<string>();
  const botAdmin =
    adminRoles.size === 0 && adminUsers.size === 0
      ? lead
      : (!!input.discordId && adminUsers.has(input.discordId)) || [...adminRoles].some((r) => roles.has(r));
  return { member, lead, botAdmin };
}

// ---------------- Веб-панель бота: вкладки ----------------

/** Вкладки панели бота (ТЗ веб-панели, 15.1): адрес `/famq/bot/<key>`. */
export const BOT_TABS = [
  {
    key: "general",
    title: "Общие",
    lead: "Сервер, системные сообщения, доступ к панели, роли персонала, начальные роли.",
  },
  {
    key: "moderation",
    title: "Модерирование",
    lead: "Роли модераторов, автомодерация, ступени наказаний, чёрный список.",
  },
  { key: "audit", title: "Аудит", lead: "Каналы логов по категориям и переключатели событий." },
  {
    key: "rating",
    title: "Рейтинг участников",
    lead: "Баллы, рейтинг, пороги и уведомления, ручные операции.",
  },
  {
    key: "notifications",
    title: "Оповещения",
    lead: "Сообщения в ЛС и каналы, шаблоны Embed, новости, дни рождения.",
  },
  { key: "commands", title: "Команды", lead: "Реестр команд: доступ, каналы, задержки, ответы." },
  { key: "reminders", title: "Напоминания", lead: "Расписания и напоминания о контрактах." },
  {
    key: "fun",
    title: "Развлечения",
    lead: "Игры и мероприятия, блэкджек и SCoin, временные голосовые каналы.",
  },
  {
    key: "contracts",
    title: "Контракты",
    lead: "Настройки, ответственные роли, каталог, отчёты, выплаты, статистика.",
  },
  {
    key: "members",
    title: "Участники и рекрутинг",
    lead: "Верификация, семейные роли, фракции, состав, смена ника и фракции, повышение.",
  },
  { key: "tasks", title: "Задачи и предложения", lead: "Задачи, исполнители, предложения, помощь с БП." },
  {
    key: "panels",
    title: "Панели Discord",
    lead: "Где выложены панели бота: публикация, обновление, пересборка.",
  },
  { key: "maintenance", title: "Обслуживание", lead: "Состояние бота, история правок, диагностика, бэкапы." },
] as const;
export type BotTab = (typeof BOT_TABS)[number]["key"];
export const isBotTab = (v: unknown): v is BotTab => BOT_TABS.some((t) => t.key === v);

// ---------------- Настройки бота (Е7) ----------------

/** Типы каналов Discord. */
export const CHANNEL_TEXT = 0;
export const CHANNEL_ANNOUNCEMENT = 5;
export const CHANNEL_FORUM = 15;
const TEXT_TYPES = [CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT] as const;

/** Что бот делает после правки: обновить состав, список ЧС, таймер поздравлений, Chief во всех заявках. */
export const FAMILY_EFFECTS = [
  "roster",
  "blacklist",
  "birthdays",
  "chief",
  "contracts",
  "warnings",
  "transport",
  "system",
  "rating",
] as const;
export type FamilyEffect = (typeof FAMILY_EFFECTS)[number];
export const isFamilyEffect = (v: unknown): v is FamilyEffect =>
  typeof v === "string" && (FAMILY_EFFECTS as readonly string[]).includes(v);

export type FamilyFieldKind =
  | "channel"
  | "role"
  | "roles"
  | "user"
  | "users"
  | "toggle"
  | "text"
  | "time"
  | "minutes"
  | "rank-roles"
  | "number"
  | "line"
  | "words"
  | "contract"
  | "color"
  | "timezone"
  | "template"
  | "log-off"
  | "channels"
  | "automod"
  | "ladder"
  | "weekday";

export interface FamilyField {
  /** Уникальный ключ поля в форме; это и ключ `settings`, если не задан `setting`. */
  key: string;
  kind: FamilyFieldKind;
  /** Ключ `settings`, если поле — свойство JSON-настройки (`prop`). */
  setting?: string;
  /** Свойство JSON-объекта настройки: `punishments.warn_points`, `contracts.panel_title`. */
  prop?: string;
  /** number: границы. */
  min?: number;
  max?: number;
  /** Нельзя выбрать тот же канал, что в этой настройке (форум задач и форум помощи с БП). */
  distinctFrom?: string;
  label: string;
  hint?: string;
  /** channel: какие типы каналов подходят. */
  channelTypes?: readonly number[];
  /** role, roles: роль выдаёт бот, поэтому она должна быть ниже его роли и не от интеграции. */
  givenByBot?: boolean;
  /** Можно очистить: настройка удаляется. Списки ролей очищаются всегда. */
  clearable?: string;
  /** Значение, когда настройки нет (toggle, text, time, minutes). */
  fallback?: boolean | string | number;
  maxLength?: number;
  /** Сменился канал — эти ключи удаляются (сообщения старого канала: бот опубликует заново). */
  resets?: readonly string[];
  effects?: readonly FamilyEffect[];
}

export interface FamilySection {
  key: string;
  /** Вкладка панели бота, где показывается раздел. */
  tab: BotTab;
  title: string;
  description: string;
  fields: readonly FamilyField[];
}

export const CHANNEL_VOICE = 2;
export const CHANNEL_CATEGORY = 4;

/** Значения `punishments` по умолчанию (как PUNISH_DEFAULTS у бота). */
export const PUNISH_FALLBACK: Readonly<Record<string, number | null>> = {
  start_points: 100,
  contract_points: 0,
  warn_points: 0,
  low_points: null,
  warn_alert: 3,
};

const punishNumber = (prop: string, label: string, hint?: string): FamilyField => ({
  ...(PUNISH_FALLBACK[prop] !== null ? { fallback: PUNISH_FALLBACK[prop]! } : {}),
  key: `${Setting.PUNISHMENTS}.${prop}`,
  setting: Setting.PUNISHMENTS,
  prop,
  kind: "number",
  label,
  min: 0,
  max: 999_999,
  ...(hint ? { hint } : {}),
});

const filterField = (
  prop: string,
  kind: FamilyFieldKind,
  label: string,
  fallback?: boolean | string | number,
): FamilyField => ({
  key: `${Setting.WORD_FILTER}.${prop}`,
  setting: Setting.WORD_FILTER,
  prop,
  kind,
  label,
  ...(fallback !== undefined ? { fallback } : {}),
});

const notifyField = (kind: NotifyKind): FamilyField => ({
  key: `${Setting.NOTIFY_TEMPLATES}.${kind}`,
  setting: Setting.NOTIFY_TEMPLATES,
  prop: kind,
  kind: "template",
  label: NOTIFY_SPECS[kind].titleOnly ? "Заголовок и цвет" : "Сообщение",
});

/** Часовой пояс сервера по умолчанию — в `reminders.ts`. */
export { DEFAULT_SERVER_TIMEZONE, isTimezone };

/** Часовые пояса в списке выбора (можно ввести и другой IANA). */
export const TIMEZONE_CHOICES: readonly string[] = [
  "Europe/Kaliningrad",
  "Europe/Moscow",
  "Europe/Samara",
  "Asia/Yekaterinburg",
  "Asia/Omsk",
  "Asia/Novosibirsk",
  "Asia/Krasnoyarsk",
  "Asia/Irkutsk",
  "Asia/Yakutsk",
  "Asia/Vladivostok",
  "Asia/Magadan",
  "Asia/Kamchatka",
  "Europe/Minsk",
  "Europe/Kyiv",
  "Asia/Yerevan",
  "Asia/Tbilisi",
  "Asia/Baku",
  "Asia/Almaty",
  "Asia/Tashkent",
  "Europe/Berlin",
  "Europe/London",
  "America/New_York",
  "UTC",
];

/** Есть ли такой часовой пояс у Intl. */
/** Группы полей `contracts` (ТЗ веб-панели, 15.6). */
const CONTRACT_GROUPS: readonly [key: string, title: string, description: string, names: SettingName[]][] = [
  [
    "submit",
    "Канал и подача",
    "Куда приходят отчёты и что нужно для подачи.",
    [
      "report_channel_id",
      "screenshot_required",
      "allow_screenshot_link",
      "static_id_label",
      "static_id_pattern",
      "submit_cooldown_sec",
    ],
  ],
  [
    "notify",
    "Уведомления",
    "ЛС автору по умолчанию; человек может поменять у себя.",
    ["dm_on_submit", "dm_on_review"],
  ],
  [
    "review",
    "Проверка",
    "Правила рассмотрения отчётов.",
    ["require_reject_reason", "reject_reason_max_length", "allow_self_review", "admin_full_access"],
  ],
  [
    "payout",
    "Файл выплаты",
    "Что попадает в файл выплаты.",
    [
      "payout_file_header",
      "payout_line_template",
      "payout_file_name_pattern",
      "multi_category_comment",
      "group_by",
    ],
  ],
  [
    "cleanup",
    "Очистка после выплаты",
    "Что бот делает с сообщениями отчётов после выплаты.",
    ["delete_messages_on_payout", "include_rejected_in_cleanup"],
  ],
  [
    "display",
    "Отображение",
    "Как показывать суммы.",
    ["currency_symbol", "currency_position", "number_locale", "top_size"],
  ],
  [
    "colors",
    "Цвета отчётов",
    "Цвет эмбеда отчёта по статусу.",
    ["color_pending", "color_approved", "color_rejected"],
  ],
  [
    "panel",
    "Панель подачи",
    "Заголовок и текст панели «Контракты» в Discord.",
    ["panel_title", "panel_description"],
  ],
  [
    "time",
    "Время контрактов",
    "Свой часовой пояс контрактов: по нему считаются даты в статистике и имени файла.",
    ["timezone"],
  ],
];

const CONTRACT_HINTS: Partial<Record<SettingName, string>> = {
  static_id_pattern: "Регулярное выражение; пусто — без проверки. Например \\d{4,6}.",
  payout_line_template: "{staticId} {amount} {comment} {memberId} {count}",
  payout_file_name_pattern: "{dd} {MM} {yy} {yyyy} {HH} {mm} {ss}",
  payout_file_header: "Пусто — без заголовка.",
  timezone: "Europe/Moscow, Asia/Yekaterinburg, UTC…",
  admin_full_access: "Право Discord «Администратор» даёт все права в контрактах.",
};

/** Поле JSON-настройки `blackjack`. */
const bj = (
  prop: keyof BlackjackSettings,
  kind: FamilyFieldKind,
  label: string,
  extra: Partial<FamilyField> = {},
): FamilyField => ({ key: `blackjack.${prop}`, setting: Setting.BLACKJACK, prop, kind, label, ...extra });

export const FAMILY_SETTINGS: readonly FamilySection[] = [
  {
    key: "access",
    tab: "general",
    title: "Доступ к панели",
    description:
      "Кто входит в эту панель как администратор: обладатели доверенных ролей и люди из списка. Пока оба списка пусты — руководство семьи. Должность сама доступа не даёт; технический администратор сайта входит всегда.",
    fields: [
      { key: Setting.SITE_ADMIN_ROLES, kind: "roles", label: "Доверенные роли администраторов" },
      { key: Setting.SITE_ADMIN_USERS, kind: "users", label: "Доверенные администраторы" },
    ],
  },
  {
    key: "main",
    tab: "members",
    title: "Каналы",
    description: "Верификация и КД на неё, приветствие, уведомления руководству.",
    fields: [
      {
        key: Setting.VERIFY_CHANNEL,
        kind: "channel",
        label: "Канал верификации",
        hint: "Панель заявок и приватные ветки. Боту нужны права создавать приватные ветки, управлять ветками и правами, писать в ветках.",
        channelTypes: [CHANNEL_TEXT],
      },
      {
        key: Setting.WELCOME_CHANNEL,
        kind: "channel",
        label: "Канал приветствия",
        channelTypes: [CHANNEL_TEXT],
      },
      {
        key: Setting.MANAGEMENT_ALERT_CHANNEL,
        kind: "channel",
        label: "Канал уведомлений руководству",
        channelTypes: [CHANNEL_TEXT],
      },
      {
        key: Setting.VERIFY_COOLDOWN,
        kind: "minutes",
        label: "КД на верификацию после отказа, минут",
        hint: "0 — без КД.",
        fallback: 0,
      },
    ],
  },
  {
    key: "family",
    tab: "members",
    title: "Семейные роли",
    description: "Обязательная роль и доп. роли при принятии.",
    fields: [
      {
        key: Setting.FAMILY_ROLE,
        kind: "role",
        label: "Семейная роль",
        hint: "Бот выдаёт её каждому принятому, по ней определяется, кто в семье (и на сайте тоже).",
        givenByBot: true,
      },
      {
        key: Setting.FAMILY_EXTRA_ROLES,
        kind: "roles",
        label: "Доп. роли при принятии",
        hint: "Рекрутёр отмечает, какие выдать (можно ни одной). Их же предлагают при повышении.",
        givenByBot: true,
      },
    ],
  },
  {
    key: "staff",
    tab: "general",
    title: "Руководство и рекрутёры",
    description: "Роли руководства, старшего состава и рекрутёров.",
    fields: [
      {
        key: Setting.MANAGEMENT_ROLES,
        kind: "roles",
        label: "Руководство",
        hint: "Модерация, личные дела, баллы, ЧС, /настройки. На сайте — настройки бота. Право Discord «Администратор» бот тоже считает руководством.",
      },
      {
        key: Setting.HIGH_STAFF_ROLES,
        kind: "roles",
        label: "Старший состав (HS)",
        hint: "Прав руководства нет, но могут ставить задачи.",
      },
      {
        key: Setting.RECRUITER_ROLES,
        kind: "roles",
        label: "Рекрутёры",
        hint: "Разбирают заявки: бот добавляет их в ветку каждой новой заявки.",
      },
      {
        key: Setting.CHIEF_RECRUITER,
        kind: "user",
        label: "Chief рекрутёров",
        hint: "Один человек: он во всех ветках заявок и может перехватить заявку. Есть и в составе.",
        clearable: "Убрать",
        effects: ["roster", "chief"],
      },
    ],
  },
  {
    key: "chiefs",
    tab: "general",
    title: "Chief хэлперов и контрактов",
    description:
      "Должности и их заместители. Назначение само по себе не даёт доступа к панели: доступ — в «Доступ к панели», права должностей согласуем отдельно.",
    fields: [
      { key: Setting.CHIEF_HELPERS, kind: "user", label: "Chief хэлперов", clearable: "Убрать" },
      { key: Setting.CHIEF_HELPERS_DEPUTIES, kind: "users", label: "Заместители Chief хэлперов" },
      { key: Setting.CHIEF_CONTRACTS, kind: "user", label: "Chief контрактов", clearable: "Убрать" },
      { key: Setting.CHIEF_CONTRACTS_DEPUTIES, kind: "users", label: "Заместители Chief контрактов" },
    ],
  },
  {
    key: "system",
    tab: "general",
    title: "Система",
    description: "Цвет системных сообщений бота, часовой пояс сервера, ник при возвращении.",
    fields: [
      {
        key: Setting.SYSTEM_COLOR,
        kind: "color",
        label: "Цвет системных сообщений",
        hint: "Цвет информационных эмбедов бота: панели, справки, приветствие.",
        clearable: "Стандартный",
        effects: ["system"],
      },
      {
        key: Setting.SERVER_TIMEZONE,
        kind: "timezone",
        label: "Часовой пояс сервера",
        fallback: DEFAULT_SERVER_TIMEZONE,
        hint: "По нему работают напоминания. Дни рождения и бэкапы — по Москве, у контрактов свой пояс.",
      },
      {
        key: Setting.RESTORE_NICK,
        kind: "toggle",
        label: "Восстановление ника",
        fallback: false,
        hint: "Бывший участник с личным делом заходит снова — бот ставит ник из дела («Ник в игре | Имя»).",
      },
    ],
  },
  {
    key: "autoroles",
    tab: "general",
    title: "Автороли",
    description: "Роли для всех, кто заходит на сервер.",
    fields: [
      {
        key: Setting.AUTOROLES,
        kind: "roles",
        label: "Автороли",
        hint: "Бот выдаёт их каждому, кто заходит на сервер, и снимает при принятии в семью.",
        givenByBot: true,
      },
    ],
  },
  {
    key: "news",
    tab: "notifications",
    title: "Новости",
    description: "Канал, куда уходит /новость.",
    fields: [
      {
        key: Setting.NEWS_CHANNEL,
        kind: "channel",
        label: "Канал новостей",
        hint: "Куда уходит /новость без указания канала.",
        channelTypes: TEXT_TYPES,
      },
    ],
  },
  {
    key: "notify-welcome",
    tab: "notifications",
    title: NOTIFY_SPECS.welcome.label,
    description: `${NOTIFY_SPECS.welcome.recipient}: каждому, кто заходит на сервер, с кнопкой-ссылкой на канал верификации.`,
    fields: [
      {
        key: Setting.WELCOME_DM_ENABLED,
        kind: "toggle",
        label: "Приветствие в ЛС",
        hint: "Каждому, кто заходит на сервер, с кнопкой-ссылкой на канал верификации.",
        fallback: true,
      },
      {
        key: Setting.WELCOME_DM_TEXT,
        kind: "text",
        label: "Текст приветствия",
        hint: "Подстановки: {user}, {channel}, {server}.",
        fallback: DEFAULT_WELCOME_DM,
        maxLength: 2000,
      },
      notifyField("welcome"),
    ],
  },
  ...NOTIFY_KINDS.filter((k) => k !== "welcome").map((kind): FamilySection => ({
    key: `notify-${kind}`,
    tab: "notifications",
    title: NOTIFY_SPECS[kind].label,
    description: `${NOTIFY_SPECS[kind].recipient}.${kind === "leave" ? " Под текстом бот добавляет сводку: ник и Static, стаж, баллы и выговоры, роли, задачи, аватар." : ""}${kind === "warn" ? " Под текстом — срок выговора и списанные баллы." : ""}`,
    fields: [notifyField(kind)],
  })),
  {
    key: "moderators",
    tab: "moderation",
    title: "Модераторы",
    description:
      "Роли модераторов: выговоры, мут, кик, бан, как у руководства. Баллы и настройки бота — только руководство. Фильтры их не трогают.",
    fields: [{ key: Setting.MODERATOR_ROLES, kind: "roles", label: "Роли модераторов" }],
  },
  {
    key: "blacklist",
    tab: "moderation",
    title: "Чёрный список",
    description: "Канал списка, уведомления, кто ведёт ЧС.",
    fields: [
      {
        key: Setting.BLACKLIST_CHANNEL,
        kind: "channel",
        label: "Канал списка ЧС",
        hint: "Бот держит там актуальный список.",
        channelTypes: TEXT_TYPES,
        resets: [Setting.BLACKLIST_MESSAGES],
        effects: ["blacklist"],
      },
      {
        key: Setting.BLACKLIST_NOTIFY_CHANNEL,
        kind: "channel",
        label: "Уведомления о людях из ЧС",
        hint: "Не задан — в канал руководства.",
        channelTypes: TEXT_TYPES,
        clearable: "В канал руководства",
      },
      { key: Setting.BLACKLIST_ROLES, kind: "roles", label: "Кто ещё ведёт ЧС (кроме руководства)" },
      {
        key: Setting.BLACKLIST_PING,
        kind: "toggle",
        label: "Тегать руководство и рекрутёров в уведомлениях",
        fallback: true,
      },
      {
        key: Setting.BLACKLIST_SHOW_REASON,
        kind: "toggle",
        label: "Причина в списке в канале",
        fallback: true,
        effects: ["blacklist"],
      },
    ],
  },
  {
    key: "suggestions",
    tab: "tasks",
    title: "Предложения",
    description: "Куда приходят предложения.",
    fields: [
      {
        key: Setting.SUGGESTIONS_CHANNEL,
        kind: "channel",
        label: "Канал предложений",
        hint: "Может быть форумом: каждое предложение станет публикацией.",
        channelTypes: [...TEXT_TYPES, CHANNEL_FORUM],
      },
    ],
  },
  {
    key: "changes",
    tab: "members",
    title: "Смена ника и фракции",
    description: "Куда приходят заявки руководству.",
    fields: [
      {
        key: Setting.CHANGE_REQUESTS_CHANNEL,
        kind: "channel",
        label: "Канал заявок",
        channelTypes: [CHANNEL_TEXT, CHANNEL_FORUM],
      },
    ],
  },
  {
    key: "promotions",
    tab: "members",
    title: "Повышение",
    description: "Роль 1 ранга и канал запросов на повышение.",
    fields: [
      {
        key: Setting.PROMOTION_ROLE,
        kind: "role",
        label: "Роль 1 ранга (до смены фамилии)",
        hint: "Только она подаёт на повышение; при одобрении бот её снимает.",
        givenByBot: true,
      },
      {
        key: Setting.PROMOTION_CHANNEL,
        kind: "channel",
        label: "Канал запросов на повышение",
        channelTypes: [CHANNEL_TEXT, CHANNEL_FORUM],
      },
    ],
  },
  {
    key: "roster",
    tab: "members",
    title: "Состав",
    description: "Роли рангов и канал актуального состава семьи.",
    fields: [
      {
        key: Setting.ROSTER,
        kind: "rank-roles",
        label: "Роли рангов",
        hint: "Человек стоит в самом высоком своём ранге. Ранг без роли в составе не показывается.",
        effects: ["roster"],
      },
      {
        key: Setting.ROSTER_CHANNEL,
        kind: "channel",
        label: "Канал состава",
        channelTypes: TEXT_TYPES,
        resets: [Setting.ROSTER_MESSAGES],
        effects: ["roster"],
      },
    ],
  },
  {
    key: "birthdays",
    tab: "notifications",
    title: "Дни рождения",
    description:
      "Канал, текст и время поздравлений. К тексту бот сам добавляет случайное пожелание и гифку, без повторов, пока не пройдёт весь список.",
    fields: [
      {
        key: Setting.BIRTHDAY_CHANNEL,
        kind: "channel",
        label: "Канал поздравлений",
        hint: "Без канала поздравления выключены. Боту нужны права видеть канал, писать и встраивать ссылки.",
        channelTypes: TEXT_TYPES,
        clearable: "Выключить",
        effects: ["birthdays"],
      },
      {
        key: Setting.BIRTHDAY_TEXT,
        kind: "text",
        label: "Текст поздравления",
        hint: "Начало поздравления, пожелание бот допишет сам. Подстановки: {user} — упоминание, {name} — ник, {age} — сколько исполняется, {server} — сервер.",
        fallback: DEFAULT_BIRTHDAY_TEXT,
        maxLength: 2000,
        effects: ["birthdays"],
      },
      {
        key: Setting.BIRTHDAY_TIME,
        kind: "time",
        label: "Время поздравления по Москве",
        fallback: DEFAULT_BIRTHDAY_TIME,
        effects: ["birthdays"],
      },
    ],
  },
  // ---------- П2: остальные разделы /настройки ----------
  {
    key: "points",
    tab: "rating",
    title: "Баллы",
    description:
      "Баллы при вступлении получает каждое новое личное дело. За одобренный контракт баллы начисляются автору отчёта (0 — не начислять). За выговор баллы списываются, но не ниже нуля.",
    fields: [
      punishNumber("start_points", "Баллы при вступлении"),
      punishNumber("contract_points", "Баллы за одобренный контракт"),
      punishNumber("warn_points", "Списать баллов за выговор"),
    ],
  },
  {
    key: "rating-channel",
    tab: "rating",
    title: "Рейтинг в канале",
    description:
      "Бот держит в канале список участников по баллам и обновляет его, когда баллы меняются (проверка раз в 10 минут).",
    fields: [
      {
        key: Setting.RATING_CHANNEL,
        kind: "channel",
        label: "Канал рейтинга",
        channelTypes: TEXT_TYPES,
        clearable: "Не публиковать",
        resets: [Setting.RATING_MESSAGES],
        effects: ["rating"],
      },
    ],
  },
  {
    key: "lowpoints",
    tab: "rating",
    title: "Мало баллов",
    description:
      "Когда баланс опускается до порога, бот тегает выбранные роли в канале уведомлений. Без порога уведомления выключены.",
    fields: [
      { ...punishNumber("low_points", "Порог «мало баллов»"), clearable: "Выключено" },
      { key: Setting.LOW_POINTS_ROLES, kind: "roles", label: "Кого тегать, когда мало баллов" },
      {
        key: Setting.PUNISH_ALERT_CHANNEL,
        kind: "channel",
        label: "Канал уведомлений",
        channelTypes: [CHANNEL_TEXT],
        clearable: "Канал руководства",
      },
    ],
  },
  {
    key: "warnings",
    tab: "moderation",
    title: "Выговоры",
    description:
      "Срок выговора задаётся в /выговор, истёкшие бот снимает сам. Список активных выговоров бот держит в выбранном канале.",
    fields: [
      punishNumber("warn_alert", "Выговоров до уведомления руководству", "0 — не уведомлять."),
      {
        key: Setting.WARNINGS_CHANNEL,
        kind: "channel",
        label: "Канал списка выговоров",
        channelTypes: [CHANNEL_TEXT],
        clearable: "Не публиковать",
        resets: [Setting.WARNINGS_MESSAGES],
        effects: ["warnings"],
      },
    ],
  },
  {
    key: "wordfilter",
    tab: "moderation",
    title: "Автомодерация: плохие слова",
    description:
      "Бот проверяет новые и изменённые сообщения. «спам*» ловит все слова с этим началом, без звёздочки — только слово целиком; можно фразы. Регистр и «ё/е» не важны. Руководство, модераторов и исключения фильтр не трогает.",
    fields: [
      filterField("enabled", "toggle", "Фильтр включён", false),
      {
        ...filterField("words", "words", "Слова"),
        hint: "По одному в строке, до 300 слов.",
      },
      filterField("delete", "toggle", "Удалять сообщение", true),
      filterField("warn_dm", "toggle", "Предупреждать в ЛС", true),
      filterField("alert", "toggle", "Сообщать руководству", false),
      {
        ...filterField("timeout_minutes", "number", "Тайм-аут автору, минут", 0),
        min: 0,
        max: MAX_TIMEOUT_MINUTES,
        hint: "0 — без тайм-аута, не больше 28 дней.",
      },
      {
        ...filterField("strike", "toggle", "Предупреждение по ступеням наказаний", false),
        hint: "Каждое нарушение — предупреждение; что за ним следует — в «Действия за нарушения».",
      },
      { key: Setting.WORD_FILTER_EXEMPT_ROLES, kind: "roles", label: "Роли-исключения" },
      filterField("exempt_channels", "channels", "Каналы-исключения"),
    ],
  },
  ...AUTOMOD_FILTERS.map((filter): FamilySection => ({
    key: `automod-${filter}`,
    tab: "moderation",
    title: `Автомодерация: ${AUTOMOD_SPECS[filter].title.toLowerCase()}`,
    description: AUTOMOD_SPECS[filter].description,
    fields: [
      {
        key: `${Setting.AUTOMOD}.${filter}`,
        setting: Setting.AUTOMOD,
        prop: filter,
        kind: "automod",
        label: "Настройки фильтра",
      },
    ],
  })),
  {
    key: "ladder",
    tab: "moderation",
    title: "Действия за нарушения",
    description:
      "Ступени для предупреждений автомодерации: первое предупреждение — первая ступень и так далее. Выговор списывает баллы, как в «Наказания и баллы».",
    fields: [{ key: Setting.AUTOMOD_LADDER, kind: "ladder", label: "Ступени" }],
  },
  {
    key: "logs",
    tab: "audit",
    title: "Каналы логов",
    description:
      "Общий канал получает все категории без своего канала, кроме «Команды», «Сообщения» и «Голос»: у них лог только в своём канале.",
    fields: [
      {
        key: logChannelKey("default"),
        kind: "channel",
        label: "Общий канал",
        channelTypes: [CHANNEL_TEXT],
        clearable: "Не задан",
      },
      ...LOG_CATEGORIES.map((c): FamilyField => ({
        key: logChannelKey(c),
        kind: "channel",
        label: LOG_CATEGORY_LABELS[c] ?? c,
        channelTypes: [CHANNEL_TEXT],
        clearable: LOG_NO_FALLBACK.has(c) ? "Не писать" : "Общий канал",
      })),
    ],
  },
  {
    key: "log-off",
    tab: "audit",
    title: "Категории и события",
    description:
      "Выключенная категория или событие не отправляется в лог-канал. В базу бот пишет всё: статистика панели не теряется.",
    fields: LOG_CATEGORIES.map((c): FamilyField => ({
      key: `${Setting.LOG_DISABLED}.${c}`,
      setting: Setting.LOG_DISABLED,
      prop: c,
      kind: "log-off",
      label: LOG_CATEGORY_LABELS[c] ?? c,
    })),
  },
  {
    key: "factions",
    tab: "members",
    title: "Фракции",
    description:
      "Фракция выбирается в начале анкеты, и бот сразу выдаёт её роль, а роли других фракций снимает.",
    fields: FACTIONS.map((name): FamilyField => ({
      key: `${Setting.FACTION_ROLES}.${name}`,
      setting: Setting.FACTION_ROLES,
      prop: name,
      kind: "role",
      label: name,
      givenByBot: true,
      clearable: "Без роли",
    })),
  },
  {
    key: "transport",
    tab: "members",
    title: "Транспорт",
    description:
      "Сколько машин один человек может держать одновременно. Список машин и публикация — в Discord.",
    fields: [
      {
        key: Setting.TRANSPORT_LIMIT,
        kind: "number",
        label: "Машин на человека",
        min: 0,
        max: 10,
        fallback: 1,
        hint: "0 — без лимита, максимум 10.",
        effects: ["transport"],
      },
    ],
  },
  {
    key: "tasks",
    tab: "tasks",
    title: "Задачи",
    description:
      "Каждая задача — публикация в форуме. Исполнителем можно назначить людей с этими ролями и из списка.",
    fields: [
      {
        key: Setting.TASKS_FORUM,
        kind: "channel",
        label: "Форум задач",
        channelTypes: [CHANNEL_FORUM],
        clearable: "Не задан",
        distinctFrom: Setting.BP_HELP_FORUM,
        hint: "Боту нужны права создавать публикации, управлять ветками и сообщениями в форуме.",
      },
      { key: Setting.TASK_ASSIGNEE_ROLES, kind: "roles", label: "Роли исполнителей" },
      { key: Setting.TASK_ASSIGNEE_USERS, kind: "users", label: "Исполнители поимённо" },
    ],
  },
  {
    key: "bphelp",
    tab: "tasks",
    title: "Помощь с БП",
    description:
      "Каждая заявка — публикация в форуме. Панель с кнопкой публикуется в разделе «Панели Discord».",
    fields: [
      {
        key: Setting.BP_HELP_FORUM,
        kind: "channel",
        label: "Форум помощи с БП",
        channelTypes: [CHANNEL_FORUM],
        clearable: "Не задан",
        distinctFrom: Setting.TASKS_FORUM,
      },
    ],
  },
  {
    key: "tempvoice",
    tab: "fun",
    title: "Временные голосовые каналы",
    description:
      "Заходишь в канал-создатель — бот создаёт личный голосовой канал и переносит туда. Пустой канал удаляется. Боту нужны права «Управлять каналами», «Управлять ролями» и «Перемещать участников».",
    fields: [
      {
        key: Setting.TEMP_VOICE_CREATOR,
        kind: "channel",
        label: "Канал-создатель",
        channelTypes: [CHANNEL_VOICE],
        clearable: "Отключено",
      },
      {
        key: Setting.TEMP_VOICE_CATEGORY,
        kind: "channel",
        label: "Категория новых каналов",
        channelTypes: [CHANNEL_CATEGORY],
        clearable: "Как у канала-создателя",
      },
      {
        key: Setting.TEMP_VOICE_NAME,
        kind: "line",
        label: "Название",
        maxLength: 100,
        fallback: DEFAULT_TEMP_VOICE_NAME,
        hint: "{user} — ник владельца.",
      },
      {
        key: Setting.TEMP_VOICE_LIMIT,
        kind: "number",
        label: "Лимит участников",
        min: 0,
        max: 99,
        hint: "0 — без лимита.",
      },
    ],
  },
  {
    key: "blackjack",
    tab: "fun",
    title: "Блэкджек",
    description:
      "Игра против дилера-бота на SCoin — игровую валюту, отдельную от баллов. Запуск — кнопкой на панели «Блэкджек» (вкладка «Панели Discord»). Победа 1:1, блэкджек 3:2 (вниз до целого), ничья — возврат ставки.",
    fields: [
      bj("enabled", "toggle", "Игра включена", { fallback: DEFAULT_BLACKJACK.enabled }),
      bj("channels", "channels", "Разрешённые каналы", { hint: "Пусто — в любом канале, где есть панель." }),
      bj("min_bet", "number", "Минимальная ставка", {
        min: 1,
        max: 1_000_000,
        fallback: DEFAULT_BLACKJACK.min_bet,
      }),
      bj("max_bet", "number", "Максимальная ставка", {
        min: 1,
        max: 1_000_000,
        fallback: DEFAULT_BLACKJACK.max_bet,
      }),
      bj("max_players", "number", "Игроков за столом", {
        min: 1,
        max: MAX_TABLE_PLAYERS,
        fallback: DEFAULT_BLACKJACK.max_players,
        hint: "1 — только одиночная игра.",
      }),
      bj("cooldown_sec", "number", "Задержка между играми, секунд", {
        min: 0,
        max: 3600,
        fallback: DEFAULT_BLACKJACK.cooldown_sec,
      }),
    ],
  },
  {
    key: "scoin",
    tab: "fun",
    title: "SCoin: баланс и начисления",
    description:
      "Стартовый баланс получает каждый при первой игре. Начисления — всем, у кого уже есть баланс, по часовому поясу сервера; если в один день совпали ежедневное и еженедельное, начисляются обе суммы. 0 — не начислять.",
    fields: [
      bj("start_balance", "number", "Стартовый баланс", {
        min: 0,
        max: 1_000_000,
        fallback: DEFAULT_BLACKJACK.start_balance,
      }),
      bj("daily_amount", "number", "Ежедневное начисление", {
        min: 0,
        max: 1_000_000,
        fallback: DEFAULT_BLACKJACK.daily_amount,
      }),
      bj("daily_time", "time", "Время ежедневного начисления", { fallback: DEFAULT_BLACKJACK.daily_time }),
      bj("weekly_amount", "number", "Еженедельное начисление", {
        min: 0,
        max: 1_000_000,
        fallback: DEFAULT_BLACKJACK.weekly_amount,
      }),
      bj("weekly_day", "weekday", "День еженедельного начисления", {
        fallback: DEFAULT_BLACKJACK.weekly_day,
      }),
      bj("weekly_time", "time", "Время еженедельного начисления", {
        fallback: DEFAULT_BLACKJACK.weekly_time,
      }),
    ],
  },
  ...CONTRACT_GROUPS.map(([key, title, description, names]): FamilySection => ({
    key: `contracts-${key}`,
    tab: "contracts",
    title,
    description,
    fields: names.map((name): FamilyField => ({
      key: `${Setting.CONTRACTS}.${name}`,
      setting: Setting.CONTRACTS,
      prop: name,
      kind: "contract",
      label: SPECS[name].label,
      hint: CONTRACT_HINTS[name],
      effects: ["contracts"],
    })),
  })),
];

export const FAMILY_FIELDS: ReadonlyMap<string, FamilyField> = new Map(
  FAMILY_SETTINGS.flatMap((s) => s.fields.map((f) => [f.key, f] as const)),
);

/** Значение поля в форме сайта. */
export type FamilyFieldValue = string | string[] | boolean | Record<string, unknown>;

/** ID из значения настройки: число или строка цифр (как toId в @shelby/db). */
export function familyIdOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return String(value);
  if (typeof value === "bigint" && value >= 0n) return value.toString();
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value).toString();
  return null;
}

const idsOf = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.map(familyIdOf).filter((v): v is string => v !== null))] : [];

/** Ключ `settings`, где лежит поле. */
export const familySettingKey = (field: FamilyField): string => field.setting ?? field.key;

/** Сырое значение поля из значения настройки: у свойства JSON-настройки — свойство объекта. */
export function familyRawValue(field: FamilyField, setting: unknown): unknown {
  if (!field.prop) return setting;
  if (field.kind === "contract") return settingsFromRaw(setting)[field.prop as SettingName];
  return setting && typeof setting === "object" && !Array.isArray(setting)
    ? (setting as Record<string, unknown>)[field.prop]
    : undefined;
}

const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const hexColor = (v: number) => `#${v.toString(16).padStart(6, "0")}`;

/**
 * Новое значение JSON-настройки после правки свойств с сайта. Остальные свойства сохраняются (в том числе
 * неизвестные сайту). `contracts` — целиком, как пишет бот (`setContractSettings`): все поля SPECS.
 * `null` у свойства — удалить его. Пустой объект — удалить настройку.
 */
export function mergeFamilySetting(
  setting: string,
  current: unknown,
  patch: Readonly<Record<string, unknown>>,
): unknown {
  if (setting === Setting.CONTRACTS) {
    const next: Record<string, unknown> = { ...settingsFromRaw(current) };
    for (const [k, v] of Object.entries(patch)) next[k] = v;
    return Object.fromEntries(Object.keys(SPECS).map((k) => [k, next[k]]));
  }
  const base: Record<string, unknown> =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete base[k];
    else base[k] = v;
  }
  return Object.keys(base).length ? base : null;
}

export { SPECS as CONTRACT_SPECS } from "../contracts/settings";

/** Пример строки файла выплаты и имени файла — для подсказки в форме. Шаблон с ошибкой — `null`. */
export function contractTemplateExample(name: string, template: string, tz = "Europe/Moscow"): string | null {
  try {
    if (name === "payout_line_template") {
      if (unknownPlaceholders(template, LINE_PLACEHOLDERS).length) return null;
      return renderTemplate(template, {
        staticId: "123456",
        amount: 150000,
        comment: "Рыба",
        memberId: "301234567890123456",
        count: 3,
      });
    }
    if (name === "payout_file_name_pattern") {
      if (unknownPlaceholders(template, NAME_PLACEHOLDERS).length) return null;
      return payoutFileName(template, new Date(), tz);
    }
  } catch {
    return null;
  }
  return null;
}

/** Значение поля контрактов для формы: флаг, `#rrggbb`, ID канала или строка. */
function contractFormValue(name: SettingName, value: unknown): FamilyFieldValue {
  const kind = SPECS[name].kind;
  if (kind === "bool") return Boolean(value);
  if (kind === "color") return typeof value === "number" ? hexColor(value) : "#000000";
  if (value === null || value === undefined) return "";
  return pyStr(value);
}

/** Текущее значение поля для показа на сайте. `raw` — из `familyRawValue` (`undefined` — настройки нет). */
export function readFamilyField(field: FamilyField, raw: unknown): FamilyFieldValue {
  switch (field.kind) {
    case "number":
      if (isWhole(raw)) return String(raw);
      return field.clearable ? "" : String(field.fallback ?? 0);
    case "line":
      return typeof raw === "string" && raw ? raw : String(field.fallback ?? "");
    case "words":
      return Array.isArray(raw) ? raw.map((w) => pyStr(w)).join("\n") : "";
    case "color":
      return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 0xffffff
        ? hexColor(raw)
        : "";
    case "timezone":
      return typeof raw === "string" && isTimezone(raw) ? raw : String(field.fallback ?? "");
    case "template": {
      const kind = field.prop as NotifyKind;
      const t = notifyTemplate(kind, { [kind]: raw });
      return {
        enabled: t.enabled ? "1" : "",
        title: t.title,
        text: t.text,
        color: t.color === null ? "" : hexColor(t.color),
      };
    }
    case "log-off":
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
    case "channels":
      return idsOf(raw);
    case "automod":
      return { ...automodConfig(field.prop as AutomodFilter, { [field.prop!]: raw }) };
    case "ladder":
      return { ...parseLadder(raw) } as unknown as Record<string, unknown>;
    case "contract":
      return contractFormValue(field.prop as SettingName, raw);
    case "channel":
    case "role":
    case "user":
      return familyIdOf(raw) ?? "";
    case "roles":
    case "users":
      return idsOf(raw);
    case "toggle":
      return raw === undefined || raw === null ? Boolean(field.fallback) : Boolean(raw);
    case "text":
      return typeof raw === "string" && raw ? raw : String(field.fallback ?? "");
    case "time":
      return parseTime(raw ?? "") ?? String(field.fallback ?? "");
    case "weekday":
      return String(isWhole(raw) && raw >= 1 && raw <= 7 ? raw : (field.fallback ?? 1));
    case "minutes":
      return String(typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : 0);
    case "rank-roles": {
      const out: Record<string, string> = {};
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
          const id = familyIdOf(v);
          if (key in FAMILY_RANK_TITLE && id) out[key] = id;
        }
      }
      return out;
    }
  }
}

/** Роль и канал сервера семьи, как их знает сайт (кэш бота). */
export interface FamilyRoleInfo {
  name: string;
  assignable: boolean;
}
export interface FamilyChannelInfo {
  name: string;
  type: number;
}

export interface FamilyCheckContext {
  roles: ReadonlyMap<string, FamilyRoleInfo>;
  channels: ReadonlyMap<string, FamilyChannelInfo>;
  /** Кто сейчас на сервере семьи (без ботов). */
  members: ReadonlySet<string>;
  /** Текущая семейная роль: её нельзя выбрать в доп. ролях. */
  familyRoleId: string | null;
}

/** Что записать: значение для `setSetting` (ID — bigint, как пишет бот) или `null` — удалить настройку. */
export type FamilyWrite = { value: unknown; log: string } | { error: string };

const roleMention = (id: string) => `<@&${id}>`;
const MAX_LIST = 25;

function checkRole(field: FamilyField, id: string, ctx: FamilyCheckContext): string | null {
  const role = ctx.roles.get(id);
  if (!role) return "роль не найдена на сервере семьи";
  if (field.givenByBot && !role.assignable)
    return `«${role.name}» выше роли бота или управляется интеграцией: бот не сможет её выдать`;
  return null;
}

/**
 * Проверить новое значение поля и превратить его в значение настройки — те же правила, что у `/настройки`.
 * `input` — из формы сайта: строка ID, список ID, флаг, текст или `{ранг: ID}`; пустое — очистить.
 */
export function checkFamilyField(field: FamilyField, input: unknown, ctx: FamilyCheckContext): FamilyWrite {
  const { label } = field;
  switch (field.kind) {
    case "channel": {
      const id = typeof input === "string" ? input.trim() : "";
      if (!id) {
        if (!field.clearable) return { error: `${label}: выбери канал.` };
        return { value: null, log: `${label}: ${field.clearable.toLowerCase()}` };
      }
      const channel = ctx.channels.get(id);
      if (!channel) return { error: `${label}: канал не найден на сервере семьи.` };
      if (field.channelTypes && !field.channelTypes.includes(channel.type))
        return { error: `${label}: канал такого типа здесь не подходит.` };
      return { value: BigInt(id), log: `${label}: <#${id}>` };
    }
    case "role": {
      const id = typeof input === "string" ? input.trim() : "";
      if (!id && field.clearable) return { value: null, log: `${label}: ${field.clearable.toLowerCase()}` };
      if (!id) return { error: `${label}: выбери роль.` };
      const problem = checkRole(field, id, ctx);
      if (problem) return { error: `${label}: ${problem}.` };
      return { value: BigInt(id), log: `${label}: ${roleMention(id)}` };
    }
    case "roles": {
      if (!Array.isArray(input)) return { error: `${label}: неверное значение.` };
      const ids = [...new Set(input.map((v) => String(v).trim()).filter(Boolean))];
      if (ids.length > MAX_LIST) return { error: `${label}: не больше ${MAX_LIST} ролей.` };
      for (const id of ids) {
        const problem = checkRole(field, id, ctx);
        if (problem) return { error: `${label}: ${problem}.` };
        if (field.key === Setting.FAMILY_EXTRA_ROLES && id === ctx.familyRoleId)
          return { error: `${label}: «${ctx.roles.get(id)!.name}» уже обязательная семейная роль.` };
      }
      if (!ids.length) return { value: null, log: `${label}: список очищен` };
      return { value: ids.map((id) => BigInt(id)), log: `${label}: ${ids.map(roleMention).join(", ")}` };
    }
    case "user": {
      const id = typeof input === "string" ? input.trim() : "";
      if (!id) {
        if (!field.clearable) return { error: `${label}: выбери человека.` };
        return { value: null, log: `${label}: убран` };
      }
      if (!ctx.members.has(id)) return { error: `${label}: нужен участник сервера семьи, не бот.` };
      return { value: BigInt(id), log: `${label}: <@${id}>` };
    }
    case "number": {
      const text = pyStrip(String(input ?? ""));
      if (!text && field.clearable) return { value: null, log: `${label}: ${field.clearable.toLowerCase()}` };
      const n = parseDigits(text);
      const min = field.min ?? 0;
      const max = field.max ?? 999_999;
      if (n === null || n < min || n > max) return { error: `${label}: целое число от ${min} до ${max}.` };
      return { value: n, log: `${label}: ${n}` };
    }
    case "line": {
      const text = pyStrip(typeof input === "string" ? input.replace(/[\r\n]+/g, " ") : "");
      if (!text) return { error: `${label}: не может быть пустым.` };
      if (field.maxLength && Array.from(text).length > field.maxLength)
        return { error: `${label}: не длиннее ${field.maxLength} символов.` };
      return { value: text, log: `${label}: «${text}»` };
    }
    case "words": {
      const words = parseWords(typeof input === "string" ? input : "");
      return { value: words, log: `${label}: ${words.length}` };
    }
    case "contract": {
      const name = field.prop as SettingName;
      let value: unknown;
      try {
        value = parseField(name, input);
      } catch (error) {
        if (error instanceof FieldError) return { error: `${error.message}.` };
        throw error;
      }
      if (SPECS[name].kind === "channel" && value !== null) {
        const channel = ctx.channels.get(String(value));
        if (!channel) return { error: `${label}: канал не найден на сервере семьи.` };
        if (channel.type !== CHANNEL_TEXT && channel.type !== CHANNEL_ANNOUNCEMENT)
          return { error: `${label}: нужен текстовый канал.` };
      }
      return { value, log: `${label}: ${describeValue(name, value)}` };
    }
    case "users": {
      if (!Array.isArray(input)) return { error: `${label}: неверное значение.` };
      const ids = [...new Set(input.map((v) => String(v).trim()).filter(Boolean))];
      if (ids.length > MAX_LIST) return { error: `${label}: не больше ${MAX_LIST} человек.` };
      for (const id of ids) {
        if (!/^\d{15,20}$/.test(id)) return { error: `${label}: «${id}» — не Discord ID.` };
      }
      if (!ids.length) return { value: null, log: `${label}: список очищен` };
      return {
        value: ids.map((id) => BigInt(id)),
        log: `${label}: ${ids.map((id) => `<@${id}>`).join(", ")}`,
      };
    }
    case "toggle": {
      if (typeof input !== "boolean") return { error: `${label}: неверное значение.` };
      return { value: input, log: `${label}: ${input ? "да" : "нет"}` };
    }
    case "text": {
      const text = pyStrip(typeof input === "string" ? input.replace(/\r\n/g, "\n") : "");
      if (!text) return { error: `${label}: текст не может быть пустым.` };
      if (field.maxLength && Array.from(text).length > field.maxLength)
        return { error: `${label}: не длиннее ${field.maxLength} символов.` };
      return { value: text, log: `${label}: изменён` };
    }
    case "time": {
      const time = parseTime(input);
      if (time === null) return { error: `${label}: время в формате ЧЧ:ММ, например 10:00.` };
      return { value: time, log: `${label}: ${time}` };
    }
    case "weekday": {
      const n = Number(input);
      if (!Number.isInteger(n) || n < 1 || n > 7) return { error: `${label}: выберите день недели.` };
      return { value: n, log: `${label}: ${WEEKDAY_LABELS[n - 1]}` };
    }
    case "minutes": {
      const minutes = parseDigits(pyStrip(String(input ?? "")));
      if (minutes === null || minutes > MAX_COOLDOWN_MINUTES)
        return { error: `${label}: целое число минут от 0 до ${MAX_COOLDOWN_MINUTES}.` };
      return { value: minutes, log: `${label}: ${minutes}` };
    }
    case "color": {
      const text = typeof input === "string" ? input.trim() : "";
      if (!text && field.clearable) return { value: null, log: `${label}: ${field.clearable.toLowerCase()}` };
      if (!/^#[0-9a-f]{6}$/i.test(text)) return { error: `${label}: цвет в формате #RRGGBB.` };
      return { value: parseInt(text.slice(1), 16), log: `${label}: ${text.toLowerCase()}` };
    }
    case "timezone": {
      const tz = typeof input === "string" ? input.trim() : "";
      if (!isTimezone(tz)) return { error: `${label}: неизвестный часовой пояс «${tz}».` };
      return { value: tz, log: `${label}: ${tz}` };
    }
    case "template":
      return checkTemplate(field, input);
    case "channels": {
      if (!Array.isArray(input)) return { error: `${label}: неверное значение.` };
      const ids = [...new Set(input.map((v) => String(v).trim()).filter(Boolean))];
      if (ids.length > MAX_LIST) return { error: `${label}: не больше ${MAX_LIST} каналов.` };
      for (const id of ids)
        if (!ctx.channels.has(id)) return { error: `${label}: канал не найден на сервере семьи.` };
      if (!ids.length) return { value: null, log: `${label}: список очищен` };
      return {
        value: ids.map((id) => BigInt(id)),
        log: `${label}: ${ids.map((id) => `<#${id}>`).join(", ")}`,
      };
    }
    case "automod": {
      const filter = field.prop as AutomodFilter;
      if (!input || typeof input !== "object" || Array.isArray(input))
        return { error: `${label}: неверное значение.` };
      const res = checkAutomodConfig(filter, input as Record<string, unknown>);
      if ("error" in res) return res;
      for (const key of ["exempt_channels", "channels"])
        for (const id of (res.value[key] as string[] | undefined) ?? [])
          if (!ctx.channels.has(id))
            return { error: `${AUTOMOD_SPECS[filter].title}: канал не найден на сервере семьи.` };
      for (const id of res.value.exempt_roles as string[])
        if (!ctx.roles.has(id))
          return { error: `${AUTOMOD_SPECS[filter].title}: роль не найдена на сервере семьи.` };
      const value = Object.fromEntries(
        Object.entries(res.value).map(([k, v]) => [
          k,
          Array.isArray(v) && ["exempt_roles", "exempt_channels", "channels"].includes(k)
            ? v.map((x) => BigInt(x as string))
            : v,
        ]),
      );
      return {
        value,
        log: `Автомодерация «${AUTOMOD_SPECS[filter].title}»: ${res.value.enabled ? "включена" : "выключена"}, настройки изменены`,
      };
    }
    case "ladder": {
      const res = checkLadder(input);
      if ("error" in res) return res;
      const steps = res.value.steps.map(
        (s, i) =>
          `${i + 1}. ${LADDER_ACTION_LABELS[s.action]}${s.minutes ? ` ${s.minutes} мин.` : ""}${s.action === "warning" ? ` (${s.duration ?? "бессрочно"})` : ""}`,
      );
      return {
        value: res.value,
        log: `Ступени наказаний: ${steps.join("; ") || "нет"}; после последней — ${LADDER_AFTER_LABELS[res.value.after].toLowerCase()}`,
      };
    }
    case "log-off": {
      const category = field.prop!;
      if (!Array.isArray(input)) return { error: `${label}: неверное значение.` };
      const events = LOG_EVENTS[category as keyof typeof LOG_EVENTS] ?? [];
      const items = [...new Set(input.map(String))];
      for (const item of items) {
        if (item !== "*" && !events.includes(item)) return { error: `${label}: нет события «${item}».` };
      }
      if (items.includes("*")) return { value: ["*"], log: `Аудит, ${label}: категория выключена` };
      if (!items.length) return { value: null, log: `Аудит, ${label}: всё включено` };
      const names = items.map((a) => LOG_ACTION_LABELS[a] ?? a);
      return { value: items.sort(), log: `Аудит, ${label}: выключены события — ${names.join(", ")}` };
    }
    case "rank-roles": {
      if (!input || typeof input !== "object" || Array.isArray(input))
        return { error: `${label}: неверное значение.` };
      const out: Record<string, bigint> = {};
      const parts: string[] = [];
      for (const [key, title] of FAMILY_RANKS) {
        const id = String((input as Record<string, unknown>)[key] ?? "").trim();
        if (!id) continue;
        if (!ctx.roles.has(id))
          return { error: `${label}: роль ранга ${title} не найдена на сервере семьи.` };
        out[key] = BigInt(id);
        parts.push(`${title} — ${roleMention(id)}`);
      }
      if (!parts.length) return { value: null, log: `${label}: все роли убраны` };
      return { value: out, log: `${label}: ${parts.join(", ")}` };
    }
  }
}

/** Шаблон оповещения из формы: `{enabled, title, text, color}` строками. */
function checkTemplate(field: FamilyField, input: unknown): FamilyWrite {
  const kind = field.prop;
  if (!isNotifyKind(kind)) return { error: "Неизвестный вид оповещения." };
  const spec = NOTIFY_SPECS[kind];
  const label = spec.label;
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { error: `${label}: неверное значение.` };
  const x = input as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
  const title = str(x.title).replace(/\n+/g, " ");
  if (!title) return { error: `${label}: заголовок не может быть пустым.` };
  if (Array.from(title).length > NOTIFY_TITLE_MAX)
    return { error: `${label}: заголовок не длиннее ${NOTIFY_TITLE_MAX} символов.` };
  const color = str(x.color);
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) return { error: `${label}: цвет в формате #RRGGBB.` };
  const value: Record<string, unknown> = { title };
  if (color) value.color = parseInt(color.slice(1), 16);
  let bad = unknownNotifyVars(kind, title);
  if (!spec.titleOnly) {
    const text = str(x.text);
    if (!text) return { error: `${label}: текст не может быть пустым.` };
    if (Array.from(text).length > NOTIFY_TEXT_MAX)
      return { error: `${label}: текст не длиннее ${NOTIFY_TEXT_MAX} символов.` };
    bad = [...bad, ...unknownNotifyVars(kind, text)];
    value.enabled = x.enabled === "1" || x.enabled === true;
    value.text = text;
  }
  if (bad.length)
    return {
      error: `${label}: нет переменных ${[...new Set(bad)].map((v) => `{${v}}`).join(", ")}. Доступны: ${spec.vars.map((v) => `{${v}}`).join(", ")}.`,
    };
  const state = spec.titleOnly ? "" : value.enabled ? ", включено" : ", выключено";
  return { value, log: `Оповещение «${label}»: шаблон изменён${state}` };
}

/** Задание боту семьи после правки на сайте: записать в лог и сделать то же, что после /настройки. */
export interface FamilyBotJob {
  /** Строки для лога настроек — по одной на изменённое поле. */
  changes: string[];
  effects: FamilyEffect[];
  /** Записи лога других категорий (контракты, баллы…) — бот пишет их в свой лог и лог-канал. */
  logs?: FamilyJobLog[];
  /** Что сделать в Discord после операции с контрактами на сайте (сообщения отчётов, ЛС автору). */
  contracts?: ContractDiscordAction[];
  /** Баланс баллов изменили на сайте: бот проверит порог «мало баллов» (как после /баллы). */
  points?: { userId: string; old: number; next: number }[];
  /** Анонсы игр с сайта: опубликовать, перенести, отменить, завершить. Такое задание не повторяется. */
  games?: GameDiscordAction[];
  /** Обслуживание (вкладка «Обслуживание»): перечитать настройки, бэкап, перезапуск процесса. Не повторяется. */
  maintenance?: MaintenanceOp[];
}

export const MAINTENANCE_OPS = ["reload", "backup", "restart"] as const;
export type MaintenanceOp = (typeof MAINTENANCE_OPS)[number];
export const MAINTENANCE_LABELS: Readonly<Record<MaintenanceOp, string>> = {
  reload: "Перечитать настройки",
  backup: "Сделать бэкап",
  restart: "Перезапустить бота",
};

/** Действия с анонсами игр (модуль games): время — ISO МСК до минут, как `starts_at`. */
export type GameDiscordAction =
  | { op: "announce"; gameId: number; startsAt: string; extra: string | null }
  | { op: "reschedule"; eventId: number; startsAt: string }
  | { op: "cancel"; eventId: number }
  | { op: "finish"; eventId: number }
  /** Перерисовать пост анонса: участник записался или снял запись на сайте. */
  | { op: "refresh"; eventId: number };

function parseGameAction(raw: unknown): GameDiscordAction | null {
  const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const id = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  const at =
    typeof x.startsAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x.startsAt) ? x.startsAt : null;
  if (x.op === "announce" && id(x.gameId) && at)
    return {
      op: "announce",
      gameId: id(x.gameId)!,
      startsAt: at,
      extra: typeof x.extra === "string" && x.extra ? x.extra : null,
    };
  if (x.op === "reschedule" && id(x.eventId) && at)
    return { op: "reschedule", eventId: id(x.eventId)!, startsAt: at };
  if ((x.op === "cancel" || x.op === "finish" || x.op === "refresh") && id(x.eventId))
    return { op: x.op, eventId: id(x.eventId)! };
  return null;
}

/**
 * Действия с контрактами в Discord, которые сайт поручает боту (сервис контрактов вызывает их у notifier):
 * обновить сообщение рассмотренного отчёта, написать автору в ЛС, закрыть (или удалить) отчёты после выплаты.
 */
export type ContractDiscordAction =
  | { op: "reviewed"; reportId: number }
  | { op: "dm"; memberId: string; kind: string; reportId: number }
  | { op: "close"; reportIds: number[]; remove: boolean };

function parseContractAction(raw: unknown): ContractDiscordAction | null {
  const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const id = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  if (x.op === "reviewed" && id(x.reportId)) return { op: "reviewed", reportId: id(x.reportId)! };
  if (x.op === "dm" && id(x.reportId) && typeof x.memberId === "string" && /^\d{17,20}$/.test(x.memberId))
    return {
      op: "dm",
      memberId: x.memberId,
      kind: typeof x.kind === "string" ? x.kind : "",
      reportId: id(x.reportId)!,
    };
  if (x.op === "close" && Array.isArray(x.reportIds)) {
    const reportIds = x.reportIds.map(id).filter((v): v is number => v !== null);
    return reportIds.length ? { op: "close", reportIds, remove: x.remove === true } : null;
  }
  return null;
}

export interface FamilyJobLog {
  category: string;
  action: string;
  message: string;
  /** О ком запись (участник), если есть. */
  user?: string | null;
  /** Текстовые файлы к записи в лог-канале (файл выплаты контрактов). */
  files?: [name: string, content: string][];
}

export function parseFamilyBotJob(raw: unknown): FamilyBotJob {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const changes = Array.isArray(obj.changes)
    ? obj.changes.filter((c): c is string => typeof c === "string")
    : [];
  const effects = Array.isArray(obj.effects) ? obj.effects.filter(isFamilyEffect) : [];
  const logs = Array.isArray(obj.logs)
    ? obj.logs.flatMap((l): FamilyJobLog[] => {
        const x = l && typeof l === "object" ? (l as Record<string, unknown>) : {};
        if (typeof x.category !== "string" || typeof x.action !== "string" || typeof x.message !== "string")
          return [];
        return [
          {
            category: x.category,
            action: x.action,
            message: x.message,
            user: typeof x.user === "string" ? x.user : null,
            ...(Array.isArray(x.files)
              ? {
                  files: x.files.filter(
                    (f): f is [string, string] =>
                      Array.isArray(f) && typeof f[0] === "string" && typeof f[1] === "string",
                  ),
                }
              : {}),
          },
        ];
      })
    : [];
  const contracts = Array.isArray(obj.contracts)
    ? obj.contracts.map(parseContractAction).filter((a): a is ContractDiscordAction => a !== null)
    : [];
  const points = Array.isArray(obj.points)
    ? obj.points.flatMap((raw) => {
        const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
        return typeof x.userId === "string" &&
          /^\d{17,20}$/.test(x.userId) &&
          Number.isInteger(x.old) &&
          Number.isInteger(x.next)
          ? [{ userId: x.userId, old: x.old as number, next: x.next as number }]
          : [];
      })
    : [];
  const maintenance = Array.isArray(obj.maintenance)
    ? [
        ...new Set(
          obj.maintenance.filter((x): x is MaintenanceOp =>
            (MAINTENANCE_OPS as readonly unknown[]).includes(x),
          ),
        ),
      ]
    : [];
  const games = Array.isArray(obj.games)
    ? obj.games.map(parseGameAction).filter((a): a is GameDiscordAction => a !== null)
    : [];
  return {
    changes,
    effects: [...new Set(effects)],
    ...(games.length ? { games } : {}),
    ...(maintenance.length ? { maintenance } : {}),
    ...(logs.length ? { logs } : {}),
    ...(contracts.length ? { contracts } : {}),
    ...(points.length ? { points } : {}),
  };
}
