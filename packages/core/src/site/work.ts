/**
 * Контроль работы (Д6, Г5в; решено 2026-12-04, этап 9).
 *
 * - Отчёт после брифинга: участник указывает организатора (сотрудник из списка — сверка по Discord ID,
 *   не по имени), период, выполненную работу и доказательства.
 * - Запрос «проделанной работы»: HAD, HighStaff, инструктор или руководство запрашивает у сотрудника
 *   период активности (например, последние 30 минут); сотрудник отвечает отчётом. Срок ответа (Q18) —
 *   настройка, по умолчанию 2 часа. Не ответил или ответ отклонён — уведомление инициатору и кнопка
 *   «Создать взыскание»; взыскание само не выдаётся.
 * - Рассматривают: HighStaff HAD, руководство — все отчёты; остальные уполномоченные — только те, где
 *   они организатор брифинга или инициатор запроса. При отказе комментарий обязателен.
 */
import type { FormMediaAnswer } from "./forms";
import { parseMskLocal } from "./absences";

export const WORK_KINDS = ["briefing", "request"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export const WORK_KIND_TITLE: Record<WorkKind, string> = {
  briefing: "После брифинга",
  request: "Проделанная работа",
};
export const WORK_REPORT_TITLE: Record<WorkKind, string> = {
  briefing: "Отчёт после брифинга",
  request: "Отчёт о проделанной работе",
};
export const isWorkKind = (v: unknown): v is WorkKind =>
  typeof v === "string" && (WORK_KINDS as readonly string[]).includes(v);

export const WORK_REPORT_STATUS_TITLE: Record<string, string> = {
  pending: "Ожидает",
  approved: "Принят",
  rejected: "Отклонён",
};

/** Запрос: открыт (ждёт ответа), просрочен (срок прошёл), ответ дан, отменён. */
export type WorkRequestPhase = "open" | "overdue" | "answered" | "cancelled";
export const WORK_REQUEST_PHASE_TITLE: Record<WorkRequestPhase, string> = {
  open: "Ждёт ответа",
  overdue: "Нет ответа в срок",
  answered: "Ответ дан",
  cancelled: "Отменён",
};

export function workRequestPhase(r: { status: string; dueAt: Date }, now = new Date()): WorkRequestPhase {
  if (r.status === "answered" || r.status === "cancelled") return r.status;
  return now.getTime() >= r.dueAt.getTime() ? "overdue" : "open";
}

// ---------------- Настройки (Ж4) ----------------

export interface WorkRules {
  /** Срок ответа на запрос, часов (Q18). */
  responseHours: number;
  /** Готовые варианты запрашиваемого периода, минут: «последние N минут». */
  periodPresets: number[];
  note: string;
}

export const WORK_LIMITS = {
  responseHours: 72,
  presets: 6,
  presetMinutes: 24 * 60,
  periodMs: 24 * 3_600_000,
  work: 2000,
  note: 1000,
  comment: 1000,
  /** Общие лимиты ТЗ на вопрос: 200 изображений и 10 видео. */
  photos: 200,
  videos: 10,
  links: 20,
} as const;

export const DEFAULT_WORK_RULES: WorkRules = { responseHours: 2, periodPresets: [30, 60], note: "" };
export const WORK_RULES_SCOPE = "WORK";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

export function checkWorkRules(raw: unknown): WorkRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const hours = Number(raw.responseHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > WORK_LIMITS.responseHours)
    return `Срок ответа — целое число часов от 1 до ${WORK_LIMITS.responseHours}.`;
  const presets = Array.isArray(raw.periodPresets) ? raw.periodPresets.map(Number) : [];
  if (presets.some((m) => !Number.isInteger(m) || m < 1 || m > WORK_LIMITS.presetMinutes))
    return `Варианты периода — минуты от 1 до ${WORK_LIMITS.presetMinutes}.`;
  const note = text(raw.note);
  if (note.length > WORK_LIMITS.note) return `Пояснение не длиннее ${WORK_LIMITS.note} знаков.`;
  return {
    responseHours: hours,
    periodPresets: [...new Set(presets)].sort((a, b) => a - b).slice(0, WORK_LIMITS.presets),
    note,
  };
}

export function parseWorkRules(json: string | null | undefined): WorkRules {
  if (!json) return structuredClone(DEFAULT_WORK_RULES);
  try {
    const r = checkWorkRules(JSON.parse(json));
    return typeof r === "string" ? structuredClone(DEFAULT_WORK_RULES) : r;
  } catch {
    return structuredClone(DEFAULT_WORK_RULES);
  }
}

/** Срок ответа на запрос, созданный в createdAt. */
export const workDueAt = (createdAt: Date, rules: WorkRules): Date =>
  new Date(createdAt.getTime() + rules.responseHours * 3_600_000);

// ---------------- Проверка ввода ----------------

const DISCORD_ID = /^\d{17,20}$/;
const SLACK_MS = 10 * 60_000;

/** Доказательства: файлы бакета и ссылки https; хотя бы одно. */
export function checkWorkEvidence(raw: unknown, mediaKey: RegExp): FormMediaAnswer | string {
  const v = isObj(raw) ? raw : {};
  const files = Array.isArray(v.files) ? [...new Set(v.files.filter((x) => typeof x === "string"))] : [];
  const links = Array.isArray(v.links) ? [...new Set(v.links.map(text).filter(Boolean))] : [];
  const videos = files.filter((f) => /\.(mp4|webm|mov)$/.test(f)).length;
  if (files.length - videos > WORK_LIMITS.photos) return `Не больше ${WORK_LIMITS.photos} фото.`;
  if (videos > WORK_LIMITS.videos) return `Не больше ${WORK_LIMITS.videos} видео.`;
  if (links.length > WORK_LIMITS.links) return `Не больше ${WORK_LIMITS.links} ссылок.`;
  if (files.some((f) => !mediaKey.test(f))) return "Файл не найден: загрузите его заново.";
  if (links.some((l) => !/^https:\/\/\S{3,490}$/i.test(l))) return "Ссылка — адрес вида https://…";
  if (!files.length && !links.length) return "Приложите доказательства: фото, видео или ссылку.";
  return { files, links };
}

function period(raw: Record<string, unknown>, now: Date): { from: Date; to: Date } | string {
  const from = parseMskLocal(raw.periodFrom);
  const to = parseMskLocal(raw.periodTo);
  if (!from || !to) return "Укажите период: начало и конец.";
  if (to.getTime() <= from.getTime()) return "Конец периода должен быть позже начала.";
  if (to.getTime() > now.getTime() + SLACK_MS) return "Период ещё не закончился.";
  if (to.getTime() - from.getTime() > WORK_LIMITS.periodMs) return "Период не длиннее суток.";
  return { from, to };
}

export interface BriefingDraft {
  organizerId: string;
  periodFrom: Date;
  periodTo: Date;
  work: string;
  evidence: FormMediaAnswer;
}

/** Отчёт после брифинга. Организатор — Discord ID из списка; самого себя указать нельзя. */
export function checkBriefingDraft(
  raw: unknown,
  me: string,
  mediaKey: RegExp,
  now = new Date(),
): BriefingDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const organizerId = typeof raw.organizerId === "string" ? raw.organizerId : "";
  if (!DISCORD_ID.test(organizerId)) return "Выберите организатора из списка.";
  if (organizerId === me) return "Организатор — другой сотрудник.";
  const p = period(raw, now);
  if (typeof p === "string") return p;
  const w = text(raw.work);
  if (!w) return "Опишите выполненную работу.";
  if (w.length > WORK_LIMITS.work) return `Работа — не длиннее ${WORK_LIMITS.work} знаков.`;
  const evidence = checkWorkEvidence(raw.evidence, mediaKey);
  if (typeof evidence === "string") return evidence;
  return { organizerId, periodFrom: p.from, periodTo: p.to, work: w, evidence };
}

/** Ответ на запрос: работа и доказательства (период задан запросом). */
export function checkWorkAnswer(
  raw: unknown,
  mediaKey: RegExp,
): { work: string; evidence: FormMediaAnswer } | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const w = text(raw.work);
  if (!w) return "Опишите проделанную работу.";
  if (w.length > WORK_LIMITS.work) return `Работа — не длиннее ${WORK_LIMITS.work} знаков.`;
  const evidence = checkWorkEvidence(raw.evidence, mediaKey);
  if (typeof evidence === "string") return evidence;
  return { work: w, evidence };
}

export interface WorkRequestDraft {
  subjectId: string;
  periodFrom: Date;
  periodTo: Date;
  note: string;
}

/**
 * Запрос работы: сотрудник из списка и период — «последние N минут» (minutes) или «от–до».
 * Запросить у самого себя нельзя.
 */
export function checkWorkRequestDraft(raw: unknown, me: string, now = new Date()): WorkRequestDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const subjectId = typeof raw.subjectId === "string" ? raw.subjectId : "";
  if (!DISCORD_ID.test(subjectId)) return "Выберите сотрудника из списка.";
  if (subjectId === me) return "У себя запросить работу нельзя.";
  let p: { from: Date; to: Date } | string;
  if (raw.minutes !== undefined && raw.minutes !== null && raw.minutes !== "") {
    const m = Number(raw.minutes);
    if (!Number.isInteger(m) || m < 1 || m > WORK_LIMITS.presetMinutes) return "Период — в минутах.";
    // Минуты — без секунд: «последние 30 минут» от текущей минуты.
    const to = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    p = { from: new Date(to.getTime() - m * 60_000), to };
  } else p = period(raw, now);
  if (typeof p === "string") return p;
  const note = text(raw.note);
  if (note.length > WORK_LIMITS.note) return `Комментарий не длиннее ${WORK_LIMITS.note} знаков.`;
  return { subjectId, periodFrom: p.from, periodTo: p.to, note };
}

export const workActionKey = (reportId: number): string => `work:${reportId}`;
export const workRequestActionKey = (requestId: number): string => `work-request:${requestId}`;
