import { type EmsActor, isChief, isLeadership } from "./ems-roles";

/**
 * Уведомления А5 и очередь в Discord.
 *
 * Решено 2026-12-09 (№114): все уведомления разложены по группам (`NOTIFICATION_GROUPS`), и любую группу
 * можно выключить — отдельно на сайте и в Discord. Обязательных больше нет.
 */

/** Фильтры страницы уведомлений (А5) — по ним раскладываются уведомления. */
export const NOTIFICATION_CATEGORIES = [
  "applications",
  "promotions",
  "absences",
  "discipline",
  "calendar",
  "system",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_TITLE: Record<NotificationCategory, string> = {
  applications: "Заявления",
  promotions: "Повышения",
  absences: "Отпуска",
  discipline: "Дисциплина",
  calendar: "Календарь",
  system: "Служебные",
};

/** Значок раздела в личных сообщениях Discord. */
const NOTIFICATION_CATEGORY_EMOJI: Record<NotificationCategory, string> = {
  applications: "📝",
  promotions: "📈",
  absences: "🏖️",
  discipline: "⚖️",
  calendar: "📅",
  system: "🔔",
};

/** Тон уведомления — цвет полосы в Discord: good — одобрено, bad — отказ или взыскание. */
export type NotificationTone = "good" | "bad";

/** Тон решения: одобрено или отказ. */
export const decisionTone = (ok: boolean): NotificationTone => (ok ? "good" : "bad");

export const isNotificationCategory = (v: unknown): v is NotificationCategory =>
  typeof v === "string" && (NOTIFICATION_CATEGORIES as readonly string[]).includes(v);

/**
 * Группы уведомлений (№114): каждое уведомление относится к одной группе, и любую группу человек
 * выключает в профиле — отдельно на сайте и в Discord. Ключ хранится в `site_notifications.reminder` и
 * `site_notification_prefs.reminder` (не длиннее 16 знаков): «calendar» — прежний ключ напоминаний календаря.
 */
export const NOTIFICATION_GROUPS = [
  "mine_forms",
  "mine_absences",
  "mine_discipline",
  "mine_staff",
  "mine_work",
  "mine_duty",
  "mine_events",
  "calendar",
  "feedback",
  "rv_forms",
  "rv_absences",
  "rv_discipline",
  "rv_events",
  "rv_work",
  "rv_exams",
  "psid",
  "truancy",
  "rv_feedback",
  "system",
] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

/** Кому группа показывается в профиле: всем, сотрудникам или по должности и отделу. */
type GroupAudience = "all" | "employee" | "staff" | "had" | "psid" | "chief";

export const NOTIFICATION_GROUP_SECTIONS = [
  { key: "mine", title: "О вас" },
  { key: "review", title: "По вашей должности" },
] as const;

export const NOTIFICATION_GROUP_INFO: Record<
  NotificationGroup,
  { title: string; hint: string; section: "mine" | "review"; audience: GroupAudience }
> = {
  mine_forms: {
    title: "Мои заявления, отчёты и экзамены",
    hint: "Решения и доработка по вашим заявлениям и отчётам, время и итог экзамена или лекции.",
    section: "mine",
    audience: "all",
  },
  mine_absences: {
    title: "Мои отпуска и перерывы",
    hint: "Одобрение, отказ, продление, изменение окончания.",
    section: "mine",
    audience: "employee",
  },
  mine_discipline: {
    title: "Мои взыскания",
    hint: "Выданные и отменённые взыскания, решения по отработке и обжалованию, сроки отработки.",
    section: "mine",
    audience: "employee",
  },
  mine_staff: {
    title: "Ранг, должность, квалификации, лицензия",
    hint: "Повышения, назначения и снятия, переводы, квалификации и лицензия парамедика.",
    section: "mine",
    audience: "employee",
  },
  mine_work: {
    title: "Запросы работы и брифинги",
    hint: "Запросы проделанной работы к вам, брифинги, где вы участник, решения по вашим отчётам о работе.",
    section: "mine",
    audience: "employee",
  },
  mine_duty: {
    title: "Дежурства",
    hint: "Дежурство закрыто автоматически, время исправлено, вас сняли с дежурства.",
    section: "mine",
    audience: "employee",
  },
  mine_events: {
    title: "Мои события календаря",
    hint: "Предложенное вами событие опубликовано или не согласовано.",
    section: "mine",
    audience: "employee",
  },
  calendar: {
    title: "Напоминания",
    hint: "О событиях, на которые вы записаны, экзаменах и проверках PSID; отмена события.",
    section: "mine",
    audience: "employee",
  },
  feedback: {
    title: "Ответы на мои замечания",
    hint: "Статус и ответ по замечаниям, которые вы отправили.",
    section: "mine",
    audience: "all",
  },
  rv_forms: {
    title: "Заявления и отчёты на рассмотрении",
    hint: "Автор доработал заявление или отчёт, который вы рассматриваете.",
    section: "review",
    audience: "staff",
  },
  rv_absences: {
    title: "Отпуска и перерывы на согласование",
    hint: "Новые заявки и продления, которые ждут вашего решения.",
    section: "review",
    audience: "staff",
  },
  rv_discipline: {
    title: "Взыскания на одобрение",
    hint: "Проекты взысканий, отработки и обжалования; просроченная отработка выданного вами.",
    section: "review",
    audience: "staff",
  },
  rv_events: {
    title: "События на согласование",
    hint: "Предложенные события календаря, которые ждут вашего решения.",
    section: "review",
    audience: "staff",
  },
  rv_work: {
    title: "Ответы на запросы работы",
    hint: "Ответы и отчёты после брифингов, которые вы запросили; нет ответа в срок.",
    section: "review",
    audience: "had",
  },
  rv_exams: {
    title: "Экзамены, которые вы принимаете",
    hint: "Сотрудник отменил запись на экзамен или лекцию.",
    section: "review",
    audience: "staff",
  },
  psid: {
    title: "Проверки PSID",
    hint: "Вы ответственный за проверку, её перенесли или убрали из графика, отмечен итог.",
    section: "review",
    audience: "psid",
  },
  truancy: {
    title: "Проверка на прогулы",
    hint: "Решения по вашим отчётам о проверке маршрута, напоминание об отчёте, изменение маршрута, неизвестные Static.",
    section: "review",
    audience: "had",
  },
  rv_feedback: {
    title: "Новые замечания тестеров",
    hint: "Ошибки, поправки и идеи со страницы «Помощь».",
    section: "review",
    audience: "chief",
  },
  system: {
    title: "Служебные предупреждения",
    hint: "Например, у человека роли двух отделов сразу.",
    section: "review",
    audience: "chief",
  },
};

export const isNotificationGroup = (v: unknown): v is NotificationGroup =>
  typeof v === "string" && (NOTIFICATION_GROUPS as readonly string[]).includes(v);

/**
 * Группы, которые человек видит в профиле: свои — по тому, сотрудник ли он, по должности — по ролям.
 * `received` — группы, уведомления которых ему уже приходили (их показываем всегда).
 */
export function notificationGroupsFor(
  a: EmsActor | null,
  opts: { admin: boolean; received?: Iterable<string> },
): NotificationGroup[] {
  const got = new Set(opts.received ?? []);
  const leader = !!a && isLeadership(a);
  const fits = (audience: GroupAudience): boolean => {
    if (opts.admin) return true;
    switch (audience) {
      case "all":
        return true;
      case "employee":
        return !!a?.employee;
      case "staff":
        return !!a && (leader || a.highStaff || a.positions.size > 0 || a.departments.has("HAD"));
      case "had":
        return !!a && (leader || a.departments.has("HAD"));
      case "psid":
        return !!a && (leader || a.departments.has("PSID"));
      case "chief":
        return !!a && isChief(a);
    }
  };
  return NOTIFICATION_GROUPS.filter((g) => got.has(g) || fits(NOTIFICATION_GROUP_INFO[g].audience));
}

export interface ReminderPref {
  site: boolean;
  discord: boolean;
}

/** Куда доставить уведомление: по настройке группы (нет настройки — везде). */
export function deliveryFor(pref: ReminderPref | undefined): ReminderPref {
  return pref ?? { site: true, discord: true };
}

// ---------------- Очередь в Discord ----------------

/** Сообщение в канал или личные сообщения: подмножество сообщения Discord, которое понимает бот. */
export interface OutboxMessage {
  /**
   * Смена ролей человека на сервере EMS (вид «roles»): что должно быть и чего быть не должно. nickPrefix —
   * новый префикс ника («Head DI»), null — ник не менять.
   */
  roles?: { add: string[]; remove: string[]; reason: string; nickPrefix?: string | null };
  content?: string;
  /** Роли, упоминание которых в content разрешено (бот пингует только их, без @everyone). */
  mentionRoles?: string[];
  embeds?: {
    title?: string;
    description?: string;
    url?: string;
    color?: number;
    /** Строка над заголовком. */
    author?: { name: string };
    footer?: { text: string };
    fields?: { name: string; value: string; inline?: boolean }[];
  }[];
  /** Кнопки-ссылки под сообщением (до 25, по 5 в ряд): открывают сайт, бот их не обрабатывает. */
  buttons?: { label: string; url: string; emoji?: string }[];
  /**
   * Постоянное сообщение в канале (вид «channel»): первое с этим ключом бот отправляет и запоминает его ID
   * (`ems_discord_posts`), следующие — правят то же сообщение. Не длиннее 64 знаков.
   */
  postKey?: string;
}

/** Сколько попыток доставки, прежде чем пометить сообщение недоставленным. */
export const OUTBOX_MAX_ATTEMPTS = 6;

/** Пауза перед следующей попыткой: 30 с, 1, 2, 4, 8 минут. */
export function outboxRetryDelayMs(attempt: number): number {
  return 30_000 * 2 ** Math.max(0, attempt - 1);
}

/**
 * Ошибки Discord, после которых повторять бесполезно: закрыты личные сообщения, нет общего сервера, пользователя,
 * канала или доступа. Сообщение сразу помечается недоставленным; уведомление на сайте остаётся.
 */
export const OUTBOX_PERMANENT_CODES: ReadonlySet<number> = new Set([
  10003, 10007, 10011, 10013, 50001, 50007, 50013, 50035, 50278,
]);

/** Цвета полосы: янтарный, зелёный и красный дизайн-системы. */
const TONE_COLOR: Record<NotificationTone | "plain", number> = {
  plain: 0xe8a33d,
  good: 0x5fc28a,
  bad: 0xd32f25,
};

/**
 * Уведомление в личные сообщения (решено 2026-12-08): раздел со значком, заголовок, текст, цвет по тону
 * и кнопка на объект сайта.
 * Ссылка — путь сайта (`/…`): полный адрес подставляет бот при отправке (`absoluteOutboxUrls`).
 */
export function notificationMessage(n: {
  category: NotificationCategory;
  tone?: NotificationTone | null;
  title: string;
  body: string;
  link: string | null;
}): OutboxMessage {
  return {
    embeds: [
      {
        author: {
          name: `${NOTIFICATION_CATEGORY_EMOJI[n.category]} ${NOTIFICATION_CATEGORY_TITLE[n.category]}`,
        },
        title: n.title.slice(0, 256),
        description: n.body.slice(0, 4000) || undefined,
        url: n.link ?? undefined,
        color: TONE_COLOR[n.tone ?? "plain"],
        footer: { text: "Сайт EMS" },
      },
    ],
    buttons: n.link
      ? [{ label: n.link.startsWith("/") ? "Открыть на сайте" : "Открыть", url: n.link }]
      : undefined,
  };
}

/**
 * Пути `/…` в ссылках embed и кнопок → полный адрес сайта. Без адреса сайта такие ссылки убираются:
 * у embed — ссылка, кнопка — целиком (Discord не примет относительный адрес).
 */
export function absoluteOutboxUrls(message: OutboxMessage, siteUrl: string | null): OutboxMessage {
  const abs = (url: string): string | null =>
    /^https?:\/\//.test(url) ? url : siteUrl && url.startsWith("/") ? new URL(url, siteUrl).toString() : null;
  let out = message;
  if (message.embeds)
    out = {
      ...out,
      embeds: message.embeds.map((e) => {
        if (!e.url) return e;
        const { url, ...rest } = e;
        const full = abs(url);
        return full ? { ...rest, url: full } : rest;
      }),
    };
  if (message.buttons)
    out = {
      ...out,
      buttons: message.buttons.flatMap((b) => {
        const full = abs(b.url);
        return full ? [{ ...b, url: full }] : [];
      }),
    };
  return out;
}

/** Цвет полосы панели сайта — акцент EMS. */
const PANEL_COLOR = 0xe8a33d;

/** Кнопки панели сайта: разделы, которые сотрудник открывает чаще всего. */
export const EMS_PANEL_LINKS: { label: string; url: string; emoji: string }[] = [
  { label: "Кабинет EMS", url: "/ems/home", emoji: "🏥" },
  { label: "Формы и отчёты", url: "/ems/forms", emoji: "📝" },
  { label: "Мой ранг", url: "/ems/me/rank", emoji: "📈" },
  { label: "Отсутствия", url: "/ems/me/absences", emoji: "🏖️" },
  { label: "Взыскания", url: "/ems/me/discipline", emoji: "⚖️" },
  { label: "Устав", url: "/ems/charter", emoji: "📕" },
  { label: "База знаний", url: "/ems/kb", emoji: "📚" },
  { label: "Календарь", url: "/calendar", emoji: "📅" },
  { label: "Доска почёта", url: "/ems/honor", emoji: "🏆" },
  { label: "Уведомления", url: "/notifications", emoji: "🔔" },
];

/**
 * Панель сайта для канала Discord (Ж5): что делается на сайте и кнопки-ссылки на разделы.
 * Вход — через Discord, права — по ролям сервера EMS.
 */
export function emsPanelMessage(): OutboxMessage {
  return {
    embeds: [
      {
        title: "Сайт EMS",
        description: [
          "Заявления, отчёты на повышение и недельники, отпуска, взыскания, экзамены и календарь — на сайте.",
          "Вход — через Discord: доступ и права берутся из ваших ролей на этом сервере.",
          "Решения по заявкам и напоминания бот присылает в личные сообщения.",
        ].join("\n\n"),
        url: "/ems/home",
        color: PANEL_COLOR,
      },
    ],
    buttons: EMS_PANEL_LINKS,
  };
}
