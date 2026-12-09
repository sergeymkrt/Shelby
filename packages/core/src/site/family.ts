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
import { DEFAULT_WELCOME_DM } from "../config";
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
  /** Руководство семьи: меняет настройки бота на сайте. */
  lead: boolean;
}

export const NO_FAMILY: FamilyActor = { member: false, lead: false };

export function resolveFamilyActor(input: {
  /** Роли на сервере семьи; не на сервере — пусто. */
  roleIds: readonly string[];
  familyRoleId: string | null;
  managementRoleIds: ReadonlySet<string>;
}): FamilyActor {
  const roles = new Set(input.roleIds);
  const lead = [...input.managementRoleIds].some((r) => roles.has(r));
  const member = lead || (input.familyRoleId !== null && roles.has(input.familyRoleId));
  return { member, lead };
}

// ---------------- Настройки бота (Е7) ----------------

/** Типы каналов Discord. */
export const CHANNEL_TEXT = 0;
export const CHANNEL_ANNOUNCEMENT = 5;
export const CHANNEL_FORUM = 15;
const TEXT_TYPES = [CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT] as const;

/** Что бот делает после правки: обновить состав, список ЧС, таймер поздравлений, Chief во всех заявках. */
export const FAMILY_EFFECTS = ["roster", "blacklist", "birthdays", "chief"] as const;
export type FamilyEffect = (typeof FAMILY_EFFECTS)[number];
export const isFamilyEffect = (v: unknown): v is FamilyEffect =>
  typeof v === "string" && (FAMILY_EFFECTS as readonly string[]).includes(v);

export type FamilyFieldKind =
  "channel" | "role" | "roles" | "user" | "toggle" | "text" | "time" | "minutes" | "rank-roles";

export interface FamilyField {
  key: string;
  kind: FamilyFieldKind;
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
  title: string;
  description: string;
  fields: readonly FamilyField[];
}

export const FAMILY_SETTINGS: readonly FamilySection[] = [
  {
    key: "main",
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
    key: "autoroles",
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
    title: "Новости и ЛС",
    description: "Канал новостей, приветствие в личку.",
    fields: [
      {
        key: Setting.NEWS_CHANNEL,
        kind: "channel",
        label: "Канал новостей",
        hint: "Куда уходит /новость без указания канала.",
        channelTypes: TEXT_TYPES,
      },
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
    ],
  },
  {
    key: "blacklist",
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
    title: "Дни рождения",
    description: "Канал, текст и время поздравлений.",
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
        hint: "Подстановки: {user} — упоминание, {name} — ник, {age} — сколько исполняется, {server} — сервер.",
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
];

export const FAMILY_FIELDS: ReadonlyMap<string, FamilyField> = new Map(
  FAMILY_SETTINGS.flatMap((s) => s.fields.map((f) => [f.key, f] as const)),
);

/** Значение поля в форме сайта. */
export type FamilyFieldValue = string | string[] | boolean | Record<string, string>;

/** ID из значения настройки: число или строка цифр (как toId в @shelby/db). */
export function familyIdOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return String(value);
  if (typeof value === "bigint" && value >= 0n) return value.toString();
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value).toString();
  return null;
}

const idsOf = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.map(familyIdOf).filter((v): v is string => v !== null))] : [];

/** Текущее значение поля из настройки (`undefined` — настройки нет) для показа на сайте. */
export function readFamilyField(field: FamilyField, raw: unknown): FamilyFieldValue {
  switch (field.kind) {
    case "channel":
    case "role":
    case "user":
      return familyIdOf(raw) ?? "";
    case "roles":
      return idsOf(raw);
    case "toggle":
      return raw === undefined || raw === null ? Boolean(field.fallback) : Boolean(raw);
    case "text":
      return typeof raw === "string" && raw ? raw : String(field.fallback ?? "");
    case "time":
      return parseTime(raw ?? "") ?? String(field.fallback ?? "");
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
    case "minutes": {
      const minutes = parseDigits(pyStrip(String(input ?? "")));
      if (minutes === null || minutes > MAX_COOLDOWN_MINUTES)
        return { error: `${label}: целое число минут от 0 до ${MAX_COOLDOWN_MINUTES}.` };
      return { value: minutes, log: `${label}: ${minutes}` };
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

/** Задание боту семьи после правки на сайте: записать в лог и сделать то же, что после /настройки. */
export interface FamilyBotJob {
  /** Строки для лога настроек — по одной на изменённое поле. */
  changes: string[];
  effects: FamilyEffect[];
}

export function parseFamilyBotJob(raw: unknown): FamilyBotJob {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const changes = Array.isArray(obj.changes)
    ? obj.changes.filter((c): c is string => typeof c === "string")
    : [];
  const effects = Array.isArray(obj.effects) ? obj.effects.filter(isFamilyEffect) : [];
  return { changes, effects: [...new Set(effects)] };
}
