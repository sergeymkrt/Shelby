/**
 * Уведомления А5 и очередь в Discord.
 *
 * Решено 2026-12-04: обязательные уведомления выключить нельзя (решения по своим заявлениям, отчётам,
 * отпускам и взысканиям, кадровые изменения, служебные предупреждения). Отключаемые — напоминания
 * календаря и о сроках, отдельно на сайте и в Discord.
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

/** Отключаемые напоминания. Уведомление без вида напоминания — обязательное. */
export const REMINDERS = ["calendar", "deadlines"] as const;
export type Reminder = (typeof REMINDERS)[number];

export const REMINDER_TITLE: Record<Reminder, { title: string; hint: string }> = {
  calendar: {
    title: "Напоминания календаря",
    hint: "О событиях, на которые вы записаны или которые создали.",
  },
  deadlines: {
    title: "Напоминания о сроках",
    hint: "Недельный отчёт, крайний срок повышения, конец отработки.",
  },
};

export const isReminder = (v: unknown): v is Reminder =>
  typeof v === "string" && (REMINDERS as readonly string[]).includes(v);

export interface ReminderPref {
  site: boolean;
  discord: boolean;
}

/** Куда доставить уведомление: обязательное — везде; напоминание — по настройке (нет настройки — везде). */
export function deliveryFor(reminder: Reminder | null, pref: ReminderPref | undefined): ReminderPref {
  if (!reminder || !pref) return { site: true, discord: true };
  return pref;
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
