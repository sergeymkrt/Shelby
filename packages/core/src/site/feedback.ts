/**
 * Замечания тестеров и пользователей (А3 «Помощь», кнопка в Header). Решено 2026-12-05: отправляет любой
 * вошедший; вид, страница (подставляется сама), текст и до FEEDBACK_LIMITS.files скриншотов. Разбирает
 * техадминистратор: статус и ответ автору; о новом замечании — уведомление техадминистраторам, о смене
 * статуса — автору.
 */

export const FEEDBACK_KINDS = ["bug", "fix", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_KIND_TITLE: Record<FeedbackKind, { title: string; hint: string }> = {
  bug: { title: "Ошибка", hint: "Что-то не работает или работает не так." },
  fix: { title: "Поправка", hint: "Неточный текст, правило, цифра или неудобство." },
  idea: { title: "Идея", hint: "Чего не хватает, что добавить." },
};

export const FEEDBACK_STATUSES = ["new", "in_progress", "done", "wontfix"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_TITLE: Record<FeedbackStatus, string> = {
  new: "Новое",
  in_progress: "В работе",
  done: "Сделано",
  wontfix: "Не будет",
};

export const isFeedbackKind = (v: unknown): v is FeedbackKind =>
  typeof v === "string" && (FEEDBACK_KINDS as readonly string[]).includes(v);
export const isFeedbackStatus = (v: unknown): v is FeedbackStatus =>
  typeof v === "string" && (FEEDBACK_STATUSES as readonly string[]).includes(v);

export const FEEDBACK_LIMITS = {
  text: 4000,
  reply: 2000,
  page: 255,
  files: 3,
  minText: 10,
  perDay: 10,
} as const;

/** Ключ скриншота: файл формы (`forms/…`), загруженный тем же человеком. */
const SCREENSHOT_KEY = /^forms\/[a-f0-9]{24}\.(jpg|png|webp)$/;

export interface FeedbackInput {
  kind: FeedbackKind;
  page: string;
  text: string;
  files: string[];
}

/** Страница сайта: путь `/…` с запросом; всё прочее — пусто. */
export function feedbackPage(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s.startsWith("/") || s.startsWith("//")) return "";
  return s.slice(0, FEEDBACK_LIMITS.page);
}

/** Проверка замечания: ошибка текстом или готовые поля. */
export function parseFeedback(raw: {
  kind: unknown;
  page: unknown;
  text: unknown;
  files: unknown;
}): FeedbackInput | string {
  if (!isFeedbackKind(raw.kind)) return "Выберите вид: ошибка, поправка или идея.";
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (text.length < FEEDBACK_LIMITS.minText) return "Опишите подробнее: что сделали и что получилось.";
  if (text.length > FEEDBACK_LIMITS.text) return `Текст — не длиннее ${FEEDBACK_LIMITS.text} знаков.`;
  const files = Array.isArray(raw.files) ? raw.files.filter((f): f is string => typeof f === "string") : [];
  if (files.length > FEEDBACK_LIMITS.files) return `Скриншотов — не больше ${FEEDBACK_LIMITS.files}.`;
  if (files.some((f) => !SCREENSHOT_KEY.test(f))) return "Скриншот не загрузился — прикрепите его ещё раз.";
  return { kind: raw.kind, page: feedbackPage(raw.page), text, files: [...new Set(files)] };
}

/** Ответ автору при смене статуса: обязателен для «Не будет» — человеку важно знать почему. */
export function feedbackReplyError(status: FeedbackStatus, reply: string): string | null {
  if (reply.length > FEEDBACK_LIMITS.reply) return `Ответ — не длиннее ${FEEDBACK_LIMITS.reply} знаков.`;
  if (status === "wontfix" && !reply.trim()) return "Напишите автору, почему не будет.";
  return null;
}
