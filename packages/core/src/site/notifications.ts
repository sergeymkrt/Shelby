/**
 * Уведомления А5 и очередь в Discord.
 *
 * Решено 2026-12-04: обязательные уведомления выключить нельзя (решения по своим заявлениям, отчётам,
 * отпускам и взысканиям, кадровые изменения, служебные предупреждения). Отключаемые — напоминания
 * календаря и о сроках, отдельно на сайте и в Discord.
 */

/** Фильтры страницы уведомлений (А5) — по ним раскладываются уведомления. system — только во «Всех». */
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
  content?: string;
  /** Роли, упоминание которых в content разрешено (бот пингует только их, без @everyone). */
  mentionRoles?: string[];
  embeds?: {
    title?: string;
    description?: string;
    url?: string;
    color?: number;
    fields?: { name: string; value: string; inline?: boolean }[];
  }[];
}

/** Сколько попыток доставки, прежде чем пометить сообщение недоставленным. */
export const OUTBOX_MAX_ATTEMPTS = 6;

/** Пауза перед следующей попыткой: 30 с, 1, 2, 4, 8 минут. */
export function outboxRetryDelayMs(attempt: number): number {
  return 30_000 * 2 ** Math.max(0, attempt - 1);
}

/**
 * Ошибки Discord, после которых повторять бесполезно: закрыты личные сообщения, нет пользователя,
 * канала или доступа. Сообщение сразу помечается недоставленным; уведомление на сайте остаётся.
 */
export const OUTBOX_PERMANENT_CODES: ReadonlySet<number> = new Set([
  10003, 10013, 50001, 50007, 50013, 50035,
]);

/**
 * Embed уведомления для личных сообщений: заголовок, текст и ссылка на объект на сайте.
 * Ссылка — путь сайта (`/…`): полный адрес подставляет бот при отправке (`absoluteOutboxUrls`).
 */
export function notificationMessage(n: { title: string; body: string; link: string | null }): OutboxMessage {
  return {
    embeds: [
      {
        title: n.title.slice(0, 256),
        description: n.body.slice(0, 4000) || undefined,
        url: n.link ?? undefined,
      },
    ],
  };
}

/** Пути `/…` в ссылках embed → полный адрес сайта. Без адреса сайта ссылки убираются (Discord их не примет). */
export function absoluteOutboxUrls(message: OutboxMessage, siteUrl: string | null): OutboxMessage {
  if (!message.embeds) return message;
  return {
    ...message,
    embeds: message.embeds.map((e) => {
      if (!e.url || /^https?:\/\//.test(e.url)) return e;
      const { url, ...rest } = e;
      return siteUrl && url.startsWith("/") ? { ...rest, url: new URL(url, siteUrl).toString() } : rest;
    }),
  };
}
