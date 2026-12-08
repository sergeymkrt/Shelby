/**
 * Экзамены и лекции (Г1, Г2, Г3, Г4; решено 2026-12-05, этап 10, часть 1).
 *
 * - Запись: экзамен из списка своего отдела (№67; на «Терапевта» — ещё PSID после заявления). Экзамены PM и PSID — в своих отделах,
 *   экзамены IN и лекция IN — в сервисе DI. Список экзаменов и предел попыток — настройка отдела (Ж4):
 *   PM и PSID правят их кураторы, IN — куратор DI. Пустой список — записаться нельзя; вопросы экзаменов
 *   не выдумываем.
 * - Поток: ожидает → экзаменатор берёт в работу (закрепляется за ним, без срока: дальше он же назначает
 *   и проводит; снять может он сам или старший — HighStaff отдела-владельца и руководство) → назначает
 *   время (МСК) и голосовой канал → «Сдан» или «Не сдан» (у лекции — «Был» / «Не был») с комментарием
 *   и доказательствами. Отменить может сам сотрудник до результата или экзаменатор. Успешный экзамен
 *   бессрочный; у результата — постоянная ссылка (карточка), её вставляют в отчёт IN на повышение.
 * - Результат — служебное действие экзаменатора в журнале (§9.6).
 * - Принимают: экзамены отдела — инструкторы и HighStaff отдела и руководство; экзамены и лекции IN —
 *   DI, инструкторы и HighStaff DI и руководство. Своё не принимают (жёсткий запрет).
 * - Уведомления: о назначении — сотруднику (обязательное), за 15 минут — напоминание (отключаемое).
 */
import { type EmsDepartment } from "./ems-roles";
import type { FormMediaAnswer } from "./forms";
import { parseMskLocal } from "./absences";

/** Отделы, у которых есть экзамены. IN ведёт DI. */
export const EXAM_DEPARTMENTS = ["PM", "PSID", "IN"] as const satisfies readonly EmsDepartment[];
export type ExamDepartment = (typeof EXAM_DEPARTMENTS)[number];
export const isExamDepartment = (v: unknown): v is ExamDepartment =>
  typeof v === "string" && (EXAM_DEPARTMENTS as readonly string[]).includes(v);

/** Чей это сервис: экзамены IN проводит и настраивает DI. */
export const examOwner = (d: ExamDepartment): EmsDepartment => (d === "IN" ? "DI" : d);

export const EXAM_KINDS = ["exam", "lecture"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];
export const EXAM_KIND_TITLE: Record<ExamKind, string> = { exam: "Экзамен", lecture: "Лекция" };
export const isExamKind = (v: unknown): v is ExamKind =>
  typeof v === "string" && (EXAM_KINDS as readonly string[]).includes(v);
/** Лекция есть только у IN. */
export const examKindAllowed = (kind: ExamKind, d: ExamDepartment) => kind === "exam" || d === "IN";

export const EXAM_STATUSES = ["pending", "scheduled", "passed", "failed", "cancelled"] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];
export const isExamStatus = (v: unknown): v is ExamStatus =>
  typeof v === "string" && (EXAM_STATUSES as readonly string[]).includes(v);
/** Открыт — результата ещё нет. */
export const isExamOpen = (s: string) => s === "pending" || s === "scheduled";

export function examStatusTitle(kind: string, status: string): string {
  if (kind === "lecture" && status === "passed") return "Был";
  if (kind === "lecture" && status === "failed") return "Не был";
  return (
    { pending: "Ожидает", scheduled: "Назначен", passed: "Сдан", failed: "Не сдан", cancelled: "Отменён" }[
      status
    ] ?? status
  );
}

// ---------------- Настройки (Ж4) ----------------

export interface ExamItem {
  /** Постоянный ключ: запись хранит его и название на момент записи. */
  id: string;
  title: string;
}

export interface ExamRules {
  exams: ExamItem[];
  /** Сколько раз можно не сдать один экзамен; null — без ограничений. Лекции не считаются. */
  attempts: number | null;
  /** Пояснение на странице записи. */
  note: string;
}

export const EXAM_LIMITS = {
  exams: 30,
  title: 100,
  attempts: 20,
  note: 1000,
  signupNote: 500,
  comment: 1000,
  photos: 200,
  videos: 10,
  links: 20,
  /** Назначить можно не дальше, чем через 30 дней. */
  aheadMs: 30 * 24 * 3_600_000,
} as const;

/** Минут до начала, за которые приходит напоминание. */
export const EXAM_REMIND_MINUTES = 15;

export const DEFAULT_EXAM_RULES: ExamRules = { exams: [], attempts: null, note: "" };
/** Область в ems_norms (не длиннее 8 знаков): EX:PM, EX:PSID, EX:IN; лекции отдельно (№79) — LE:IN. */
export const examRulesScope = (d: ExamDepartment, kind: ExamKind = "exam"): string =>
  `${kind === "lecture" ? "LE" : "EX"}:${d}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
const EXAM_ID = /^[a-z0-9]{1,16}$/;

/**
 * Проверка настроек. Новые экзамены приходят без id — его даёт newId (на сервере — случайный);
 * id существующих сохраняются, чтобы прежние записи находили свой экзамен.
 */
export function checkExamRules(raw: unknown, newId: () => string): ExamRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const list = Array.isArray(raw.exams) ? raw.exams : [];
  if (list.length > EXAM_LIMITS.exams) return `Не больше ${EXAM_LIMITS.exams} экзаменов.`;
  const exams: ExamItem[] = [];
  for (const e of list) {
    const title = text(isObj(e) ? e.title : "");
    if (!title) return "У экзамена должно быть название.";
    if (title.length > EXAM_LIMITS.title) return `Название не длиннее ${EXAM_LIMITS.title} знаков.`;
    const given = isObj(e) && typeof e.id === "string" && EXAM_ID.test(e.id) ? e.id : "";
    let id = given;
    while (!id || exams.some((x) => x.id === id)) id = newId();
    if (exams.some((x) => x.title.toLowerCase() === title.toLowerCase()))
      return `Экзамен «${title}» уже есть в списке.`;
    exams.push({ id, title });
  }
  let attempts: number | null = null;
  if (raw.attempts !== null && raw.attempts !== undefined && raw.attempts !== "") {
    const n = Number(raw.attempts);
    if (!Number.isInteger(n) || n < 1 || n > EXAM_LIMITS.attempts)
      return `Попыток — от 1 до ${EXAM_LIMITS.attempts} или без ограничений.`;
    attempts = n;
  }
  const note = text(raw.note);
  if (note.length > EXAM_LIMITS.note) return `Пояснение не длиннее ${EXAM_LIMITS.note} знаков.`;
  return { exams, attempts, note };
}

export function parseExamRules(json: string | null | undefined): ExamRules {
  if (!json) return structuredClone(DEFAULT_EXAM_RULES);
  try {
    const r = checkExamRules(JSON.parse(json), () => Math.random().toString(36).slice(2, 10));
    return typeof r === "string" ? structuredClone(DEFAULT_EXAM_RULES) : r;
  } catch {
    return structuredClone(DEFAULT_EXAM_RULES);
  }
}

// ---------------- Запись ----------------

export interface ExamSignup {
  department: ExamDepartment;
  kind: ExamKind;
  exam: ExamItem;
  note: string;
}

/** Прежние записи сотрудника на этот экзамен (без лекций). */
export interface ExamHistoryItem {
  kind: string;
  examKey: string;
  status: string;
}

/**
 * Можно ли записаться: нет открытой записи на то же, экзамен не сдан, неудачных попыток меньше предела.
 * Лекцию можно посещать сколько угодно, но не две записи сразу.
 */
export function signupBlock(
  kind: ExamKind,
  examKey: string,
  rules: ExamRules,
  history: readonly ExamHistoryItem[],
): string | null {
  const same = history.filter((h) => h.kind === kind && h.examKey === examKey);
  if (same.some((h) => isExamOpen(h.status)))
    return kind === "lecture" ? "Вы уже записаны на эту лекцию." : "Вы уже записаны на этот экзамен.";
  if (kind === "lecture") return null;
  if (same.some((h) => h.status === "passed")) return "Этот экзамен уже сдан.";
  const failed = same.filter((h) => h.status === "failed").length;
  if (rules.attempts !== null && failed >= rules.attempts)
    return `Попытки закончились: не сдан ${failed} раз из ${rules.attempts} возможных.`;
  return null;
}

/** Запись: отдел, вид, экзамен из списка отдела, комментарий (например, ссылка на инструктаж). */
export function checkExamSignup(
  raw: unknown,
  rulesOf: (d: ExamDepartment, kind: ExamKind) => ExamRules,
  history: readonly ExamHistoryItem[],
): ExamSignup | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (!isExamDepartment(raw.department)) return "Выберите отдел.";
  const department = raw.department;
  const kind = isExamKind(raw.kind) ? raw.kind : "exam";
  if (!examKindAllowed(kind, department)) return "Лекции есть только у IN.";
  const rules = rulesOf(department, kind);
  const exam = rules.exams.find((e) => e.id === raw.examId);
  if (!exam)
    return rules.exams.length
      ? `Выберите ${kind === "lecture" ? "лекцию" : "экзамен"} из списка.`
      : `Список ${kind === "lecture" ? "лекций" : "экзаменов"} отдела пока пуст.`;
  const note = text(raw.note);
  if (note.length > EXAM_LIMITS.signupNote) return `Комментарий не длиннее ${EXAM_LIMITS.signupNote} знаков.`;
  const block = signupBlock(kind, exam.id, rules, history);
  if (block) return block;
  return { department, kind, exam, note };
}

// ---------------- Назначение и результат ----------------

const DISCORD_ID = /^\d{17,20}$/;
const SLACK_MS = 5 * 60_000;

/** Время (МСК, не в прошлом, не дальше 30 дней) и голосовой канал из списка сервера. */
export function checkExamSchedule(
  raw: unknown,
  voiceIds: ReadonlySet<string>,
  now = new Date(),
): { scheduledAt: Date; channelId: string } | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const at = parseMskLocal(raw.scheduledAt);
  if (!at) return "Укажите дату и время.";
  if (at.getTime() < now.getTime() - SLACK_MS) return "Время уже прошло.";
  if (at.getTime() > now.getTime() + EXAM_LIMITS.aheadMs)
    return "Назначить можно не дальше, чем через 30 дней.";
  const channelId = typeof raw.channelId === "string" ? raw.channelId : "";
  if (!DISCORD_ID.test(channelId) || !voiceIds.has(channelId)) return "Выберите голосовой канал из списка.";
  return { scheduledAt: at, channelId };
}

export interface ExamResult {
  passed: boolean;
  comment: string;
  evidence: FormMediaAnswer;
}

/** Результат: сдан или нет; при «Не сдан» комментарий обязателен; доказательства — по желанию. */
export function checkExamResult(raw: unknown, mediaKey: RegExp): ExamResult | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (typeof raw.passed !== "boolean") return "Выберите результат.";
  const comment = text(raw.comment);
  if (comment.length > EXAM_LIMITS.comment) return `Комментарий не длиннее ${EXAM_LIMITS.comment} знаков.`;
  if (!raw.passed && !comment) return "Напишите, почему не сдан.";
  const v = isObj(raw.evidence) ? raw.evidence : {};
  const files = Array.isArray(v.files) ? [...new Set(v.files.filter((x) => typeof x === "string"))] : [];
  const links = Array.isArray(v.links) ? [...new Set(v.links.map(text).filter(Boolean))] : [];
  const videos = files.filter((f) => /\.(mp4|webm|mov)$/.test(f)).length;
  if (files.length - videos > EXAM_LIMITS.photos) return `Не больше ${EXAM_LIMITS.photos} фото.`;
  if (videos > EXAM_LIMITS.videos) return `Не больше ${EXAM_LIMITS.videos} видео.`;
  if (links.length > EXAM_LIMITS.links) return `Не больше ${EXAM_LIMITS.links} ссылок.`;
  if (files.some((f) => !mediaKey.test(f))) return "Файл не найден: загрузите его заново.";
  if (links.some((l) => !/^https:\/\/\S{3,490}$/i.test(l))) return "Ссылка — адрес вида https://…";
  return { passed: raw.passed, comment, evidence: { files, links } };
}

export const examActionKey = (id: number): string => `exam:${id}`;
