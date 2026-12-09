/**
 * Движок форм (§8, §11.1, Ж3): схема формы как данные, проверка ответов, статусы заявки.
 *
 * Схема хранится в базе JSON-ом; каждая публикация — новая версия, отправленная заявка хранит номер
 * своей версии и показывается по ней (приёмка 22). Проверка ответов — одна функция для черновика
 * (мягко: только типы и лимиты) и для отправки (обязательность, варианты, условия показа).
 *
 * Решено 2026-12-04 (этап 5): фото — JPEG, PNG, WebP до 10 МБ; видео — MP4, WebM, MOV до 100 МБ; на вопрос
 * до 200 фото и до 10 видео (§8.1). Файлы — в бакете под `forms/`, без автоудаления. Анонимная форма: автора
 * не видит никто, кроме техадминистратора; по публичной ссылке — только номер и статус.
 */
import { isSafeHref } from "./content";
import type { EmsObject } from "./ems-rights";
import type { OutboxMessage } from "./notifications";

// ---------------- Вопросы ----------------

export const FORM_QUESTION_TYPES = [
  "text",
  "number",
  "select",
  "checkboxes",
  "datetime",
  "photo",
  "video",
  "url",
] as const;
export type FormQuestionType = (typeof FORM_QUESTION_TYPES)[number];

export const FORM_QUESTION_TYPE_TITLE: Record<FormQuestionType, string> = {
  text: "Текст",
  number: "Число",
  select: "Выбор одного",
  checkboxes: "Флажки",
  datetime: "Дата и время",
  photo: "Фото",
  video: "Видео",
  url: "Ссылка",
};

/** Показывать вопрос, только если в вопросе-выборе выше выбран один из вариантов. */
export interface FormCondition {
  questionId: string;
  anyOf: string[];
}

interface QuestionBase {
  /** Латиница, цифры, «_»: ключ ответа. Не меняется после публикации. */
  id: string;
  title: string;
  hint: string;
  required: boolean;
  showIf: FormCondition | null;
}

export type FormQuestion =
  | (QuestionBase & { type: "text"; multiline: boolean; maxLength: number })
  | (QuestionBase & { type: "number"; min: number | null; max: number | null; integer: boolean })
  | (QuestionBase & { type: "select"; options: string[] })
  | (QuestionBase & { type: "checkboxes"; options: string[] })
  | (QuestionBase & { type: "datetime"; mode: "date" | "time" | "datetime" })
  | (QuestionBase & {
      type: "photo" | "video";
      maxFiles: number;
      links: boolean;
      /** Баллы за одно засчитанное доказательство (файл или ссылку); null — не считается (Ж4). */
      weight: number | null;
    })
  | (QuestionBase & { type: "url" });

export interface FormSchema {
  questions: FormQuestion[];
}

export const FORM_LIMITS = {
  questions: 80,
  title: 300,
  hint: 1000,
  options: 50,
  option: 200,
  textMax: 8000,
  textDefault: 1000,
  links: 20,
  url: 1000,
  weight: 1000,
} as const;

// ---------------- Файлы ----------------

export type FormMediaKind = "photo" | "video";

export const FORM_MEDIA: Record<
  FormMediaKind,
  { types: Record<string, string>; maxBytes: number; maxFiles: number; label: string }
> = {
  photo: {
    types: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" },
    maxBytes: 10 * 1024 * 1024,
    maxFiles: 200,
    label: "JPEG, PNG или WebP до 10 МБ",
  },
  video: {
    types: { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" },
    maxBytes: 100 * 1024 * 1024,
    maxFiles: 10,
    label: "MP4, WebM или MOV до 100 МБ",
  },
};

/** Ключ файла формы в бакете: `forms/<24 hex>.<расширение>`. */
export const FORM_MEDIA_KEY = /^forms\/[a-f0-9]{24}\.(jpg|png|webp|mp4|webm|mov)$/;

export const formMediaKindOf = (key: string): FormMediaKind | null =>
  !FORM_MEDIA_KEY.test(key) ? null : /\.(mp4|webm|mov)$/.test(key) ? "video" : "photo";

/**
 * Архив вместо отдельных файлов (решено 2026-12-09): в вопросах формы с фото и видео можно приложить ZIP, RAR
 * или 7z — проверяющий скачивает и оценивает его целиком, указывая, сколько действий засчитано. Тип файла в
 * браузере у архивов часто пустой, поэтому он определяется по расширению имени.
 */
export const FORM_ARCHIVE = {
  types: {
    "application/zip": "zip",
    "application/vnd.rar": "rar",
    "application/x-7z-compressed": "7z",
  } as Record<string, string>,
  maxBytes: 200 * 1024 * 1024,
  label: "архив ZIP, RAR или 7z до 200 МБ",
};

/** Ключ архива формы в бакете: `forms/<24 hex>.zip|rar|7z`. */
export const FORM_ARCHIVE_KEY = /^forms\/[a-f0-9]{24}\.(zip|rar|7z)$/;

/** Тип архива по имени файла («Скрины.ZIP» → application/zip) или null. */
export function archiveTypeOf(name: string): string | null {
  const ext = name.toLowerCase().match(/\.(zip|rar|7z)$/)?.[1];
  return ext ? (Object.entries(FORM_ARCHIVE.types).find(([, e]) => e === ext)?.[0] ?? null) : null;
}

export type FormFileKind = FormMediaKind | "archive";

/** Вид файла ответа: фото, видео или архив. */
export const formFileKindOf = (key: string): FormFileKind | null =>
  FORM_ARCHIVE_KEY.test(key) ? "archive" : formMediaKindOf(key);

// ---------------- Настройки формы ----------------

/**
 * Кто подаёт: любой вошедший (публичные формы, §11.4), вошедший не из EMS (№83) или сотрудник EMS. Без
 * входа подать нельзя.
 */
export const FORM_AUDIENCES = ["signed-in", "outside", "ems"] as const;
export type FormAudience = (typeof FORM_AUDIENCES)[number];
export const FORM_AUDIENCE_TITLE: Record<FormAudience, string> = {
  "signed-in": "Любой, кто вошёл через Discord",
  outside: "Вошёл через Discord, но не состоит в EMS",
  ems: "Сотрудник EMS",
};

/**
 * Чем форма является для прав (§7.5): от этого зависит, кто её рассматривает. «forms» — прочие заявления:
 * по умолчанию их рассматривают CD/DCD, остальным — точечными правами (Ж2).
 */
export const FORM_RIGHTS_OBJECTS = ["reports", "absences", "punishments", "forms", "staff"] as const;
export type FormRightsObject = (typeof FORM_RIGHTS_OBJECTS)[number] & EmsObject;
export const FORM_RIGHTS_OBJECT_TITLE: Record<FormRightsObject, string> = {
  reports: "Отчёт",
  absences: "Отпуск или перерыв",
  punishments: "Взыскание",
  forms: "Заявление",
  staff: "Кадровое заявление",
};
export const FORM_REPORT_KINDS = ["promotion", "weekly"] as const;
export type FormReportKind = (typeof FORM_REPORT_KINDS)[number];
export const FORM_REPORT_KIND_TITLE: Record<FormReportKind, string> = {
  promotion: "На повышение",
  weekly: "Недельный",
};

const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/** Адрес формы из отдела и названия (№75): «Отчёт на повышение» отдела PM → pm-otchet-na-povyshenie. */
export function formSlug(title: string, department: string): string {
  const words = title
    .toLowerCase()
    .replace(/[а-яё]/g, (c) => TRANSLIT[c] ?? "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const dept = department.toLowerCase();
  if (!words.length) return "";
  const slug = [...(dept ? [dept] : []), ...words.filter((w) => w !== dept)].join("-");
  return slug.slice(0, 60).replace(/-+$/, "");
}

/** Адрес, если первый занят: …-2, …-3. */
export const formSlugVariant = (slug: string, n: number) => (n < 2 ? slug : `${slug.slice(0, 58)}-${n}`);

export const FORM_SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;

// ---------------- Разбор схемы ----------------

const QUESTION_ID = /^[a-z][a-z0-9_]{0,31}$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Проверить схему из конструктора или базы. Возвращает чистую схему или список ошибок
 * («Вопрос 3: …») — конструктор показывает их перед публикацией.
 */
export function parseFormSchema(value: unknown): { schema: FormSchema; errors: string[] } {
  const errors: string[] = [];
  const raw = isObj(value) && Array.isArray(value.questions) ? value.questions : [];
  if (raw.length > FORM_LIMITS.questions) errors.push(`Вопросов больше ${FORM_LIMITS.questions}.`);
  const questions: FormQuestion[] = [];
  const seen = new Map<string, FormQuestion>();

  raw.slice(0, FORM_LIMITS.questions).forEach((q, i) => {
    const n = `Вопрос ${i + 1}`;
    if (!isObj(q)) return void errors.push(`${n}: не вопрос.`);
    const id = str(q.id, 32);
    const type = q.type as FormQuestionType;
    if (!(FORM_QUESTION_TYPES as readonly string[]).includes(type))
      return void errors.push(`${n}: неизвестный тип.`);
    if (!QUESTION_ID.test(id)) errors.push(`${n}: ключ — латиница, цифры и «_», с буквы.`);
    else if (seen.has(id)) errors.push(`${n}: ключ «${id}» уже есть.`);
    const title = str(q.title, FORM_LIMITS.title);
    if (!title) errors.push(`${n}: нет текста вопроса.`);

    let showIf: FormCondition | null = null;
    if (isObj(q.showIf)) {
      const target = seen.get(str(q.showIf.questionId, 32));
      const anyOf = Array.isArray(q.showIf.anyOf)
        ? q.showIf.anyOf.map((o) => str(o, FORM_LIMITS.option))
        : [];
      if (!target || (target.type !== "select" && target.type !== "checkboxes"))
        errors.push(`${n}: условие — только по вопросу-выбору выше.`);
      else if (!anyOf.length || anyOf.some((o) => !target.options.includes(o)))
        errors.push(`${n}: в условии нет такого варианта.`);
      else showIf = { questionId: target.id, anyOf: [...new Set(anyOf)] };
    }
    const base = { id, title, hint: str(q.hint, FORM_LIMITS.hint), required: q.required === true, showIf };

    let question: FormQuestion;
    switch (type) {
      case "text": {
        const maxLength = Math.round(num(q.maxLength) ?? FORM_LIMITS.textDefault);
        if (maxLength < 1 || maxLength > FORM_LIMITS.textMax)
          errors.push(`${n}: длина ответа от 1 до ${FORM_LIMITS.textMax}.`);
        question = {
          ...base,
          type,
          multiline: q.multiline === true,
          maxLength: Math.min(Math.max(maxLength, 1), FORM_LIMITS.textMax),
        };
        break;
      }
      case "number": {
        const min = num(q.min);
        const max = num(q.max);
        if (min !== null && max !== null && min > max) errors.push(`${n}: минимум больше максимума.`);
        question = { ...base, type, min, max, integer: q.integer === true };
        break;
      }
      case "select":
      case "checkboxes": {
        const options = Array.isArray(q.options) ? q.options.map((o) => str(o, FORM_LIMITS.option)) : [];
        if (!options.length) errors.push(`${n}: нет вариантов.`);
        if (options.some((o) => !o)) errors.push(`${n}: пустой вариант.`);
        if (new Set(options).size !== options.length) errors.push(`${n}: варианты повторяются.`);
        if (options.length > FORM_LIMITS.options)
          errors.push(`${n}: вариантов больше ${FORM_LIMITS.options}.`);
        question = { ...base, type, options: options.slice(0, FORM_LIMITS.options) };
        break;
      }
      case "datetime": {
        const mode = q.mode === "date" || q.mode === "time" ? q.mode : "datetime";
        question = { ...base, type, mode };
        break;
      }
      case "photo":
      case "video": {
        const limit = FORM_MEDIA[type].maxFiles;
        const maxFiles = Math.round(num(q.maxFiles) ?? limit);
        if (maxFiles < 1 || maxFiles > limit) errors.push(`${n}: файлов от 1 до ${limit}.`);
        const rawWeight = q.weight === "" || q.weight === undefined ? null : q.weight;
        let weight = rawWeight === null ? null : num(rawWeight);
        if (weight !== null && !(weight >= 0 && weight <= FORM_LIMITS.weight)) {
          errors.push(`${n}: вес от 0 до ${FORM_LIMITS.weight}.`);
          weight = null;
        } else if (rawWeight !== null && weight === null) errors.push(`${n}: вес — число.`);
        question = {
          ...base,
          type,
          maxFiles: Math.min(Math.max(maxFiles, 1), limit),
          links: q.links === true,
          weight: weight === null ? null : Math.round(weight * 100) / 100,
        };
        break;
      }
      case "url":
        question = { ...base, type };
        break;
    }
    questions.push(question);
    if (id && !seen.has(id)) seen.set(id, question);
  });

  if (!questions.length && !errors.length) errors.push("В форме нет вопросов.");
  return { schema: { questions }, errors };
}

// ---------------- Ответы ----------------

export interface FormMediaAnswer {
  files: string[];
  links: string[];
}
export type FormAnswer = string | number | string[] | FormMediaAnswer;
export type FormAnswers = Record<string, FormAnswer>;

/** Пустой ответ: в заявке и в embed его нет. */
export function isEmptyAnswer(a: FormAnswer | undefined): boolean {
  if (a === undefined || a === "") return true;
  if (Array.isArray(a)) return a.length === 0;
  if (typeof a === "object") return a.files.length === 0 && a.links.length === 0;
  return false;
}

/** Виден ли вопрос при этих ответах: условие по вопросу-выбору выше (и тот сам виден). */
export function isQuestionVisible(schema: FormSchema, q: FormQuestion, answers: FormAnswers): boolean {
  if (!q.showIf) return true;
  const target = schema.questions.find((x) => x.id === q.showIf!.questionId);
  if (!target || !isQuestionVisible(schema, target, answers)) return false;
  const a = answers[target.id];
  const picked = typeof a === "string" ? [a] : Array.isArray(a) ? a : [];
  return picked.some((p) => q.showIf!.anyOf.includes(p));
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validDate = (s: string) => {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};
function validDateTime(mode: "date" | "time" | "datetime", s: string): boolean {
  if (mode === "date") return validDate(s);
  if (mode === "time") return TIME.test(s);
  const [d, t] = s.split("T");
  return !!d && !!t && validDate(d) && TIME.test(t);
}
const isHttpUrl = (s: string) => /^https?:\/\//i.test(s) && isSafeHref(s) && s.length <= FORM_LIMITS.url;

export interface AnswersCheck {
  /** Ответы без скрытых условием и пустых вопросов, приведённые к типам. */
  answers: FormAnswers;
  /** Ошибки по ключу вопроса. */
  errors: Record<string, string>;
}

/**
 * Проверить ответы по схеме. `final` — отправка: обязательные, варианты и форматы строго.
 * Черновик (`final: false`) сохраняет то, что можно сохранить, и не ругается на незаполненное.
 * Файлы проверяются только по виду ключа; чьи они и есть ли в бакете — проверяет сервер по базе.
 */
export function checkAnswers(schema: FormSchema, raw: unknown, final: boolean): AnswersCheck {
  const input = isObj(raw) ? raw : {};
  const answers: FormAnswers = {};
  const errors: Record<string, string> = {};

  // Сначала приводим к типам все ответы (видимость зависит от ответов выше), потом убираем скрытые.
  for (const q of schema.questions) {
    const v = input[q.id];
    const fail = (msg: string) => {
      if (final) errors[q.id] = msg;
    };
    switch (q.type) {
      case "text": {
        if (typeof v !== "string") break;
        const s = q.multiline ? v.replace(/\r\n/g, "\n").trim() : v.replace(/\s+/g, " ").trim();
        if (s.length > q.maxLength) {
          errors[q.id] = `Не длиннее ${q.maxLength} символов.`;
          answers[q.id] = s.slice(0, q.maxLength);
        } else if (s) answers[q.id] = s;
        break;
      }
      case "number": {
        const n =
          typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : null;
        if (n === null) break;
        if (!Number.isFinite(n)) fail("Нужно число.");
        else if (q.integer && !Number.isInteger(n)) fail("Нужно целое число.");
        else if (q.min !== null && n < q.min) fail(`Не меньше ${q.min}.`);
        else if (q.max !== null && n > q.max) fail(`Не больше ${q.max}.`);
        if (Number.isFinite(n)) answers[q.id] = n;
        break;
      }
      case "select": {
        if (typeof v !== "string" || !v) break;
        if (q.options.includes(v)) answers[q.id] = v;
        else fail("Выберите вариант из списка.");
        break;
      }
      case "checkboxes": {
        if (!Array.isArray(v)) break;
        const picked = q.options.filter((o) => v.includes(o));
        if (picked.length !== new Set(v).size) fail("Выберите варианты из списка.");
        if (picked.length) answers[q.id] = picked;
        break;
      }
      case "datetime": {
        if (typeof v !== "string" || !v.trim()) break;
        const s = v.trim();
        if (validDateTime(q.mode, s)) answers[q.id] = s;
        else
          fail(
            q.mode === "date" ? "Нужна дата." : q.mode === "time" ? "Нужно время." : "Нужны дата и время.",
          );
        break;
      }
      case "photo":
      case "video": {
        if (!isObj(v)) break;
        const files = Array.isArray(v.files)
          ? [
              ...new Set(
                v.files.filter(
                  (f): f is string =>
                    typeof f === "string" && [q.type, "archive"].includes(formFileKindOf(f) ?? ""),
                ),
              ),
            ]
          : [];
        const links =
          q.links && Array.isArray(v.links)
            ? [
                ...new Set(
                  v.links
                    .filter((l): l is string => typeof l === "string")
                    .map((l) => l.trim())
                    .filter(Boolean),
                ),
              ]
            : [];
        if (files.length > q.maxFiles) errors[q.id] = `Не больше ${q.maxFiles} файлов.`;
        if (links.length > FORM_LIMITS.links) errors[q.id] = `Не больше ${FORM_LIMITS.links} ссылок.`;
        const goodLinks = links.filter(isHttpUrl);
        if (goodLinks.length !== links.length) fail("Ссылка — адрес https://….");
        const a = {
          files: files.slice(0, q.maxFiles),
          links: (final ? goodLinks : links).slice(0, FORM_LIMITS.links),
        };
        if (!isEmptyAnswer(a)) answers[q.id] = a;
        break;
      }
      case "url": {
        if (typeof v !== "string" || !v.trim()) break;
        const s = v.trim().slice(0, FORM_LIMITS.url);
        if (!isHttpUrl(s)) fail("Ссылка — адрес https://….");
        answers[q.id] = s;
        break;
      }
    }
  }

  for (const q of schema.questions) {
    if (!isQuestionVisible(schema, q, answers)) {
      delete answers[q.id];
      delete errors[q.id];
    } else if (final && q.required && isEmptyAnswer(answers[q.id]) && !errors[q.id]) {
      errors[q.id] = "Обязательный вопрос.";
    }
  }
  return { answers, errors };
}

/** Все ключи файлов в ответах. */
export function answerMediaKeys(answers: FormAnswers): string[] {
  return Object.values(answers).flatMap((a) => (typeof a === "object" && !Array.isArray(a) ? a.files : []));
}

/** Ответ текстом: для embed и поиска. Файлы — числом. */
export function answerText(q: FormQuestion, a: FormAnswer): string {
  if (typeof a === "string") {
    if (q.type !== "datetime") return a;
    const [d, t] = a.split("T");
    const date = (s: string) => s.split("-").reverse().join(".");
    return q.mode === "time" ? a : q.mode === "date" ? date(a) : `${date(d!)} ${t} МСК`;
  }
  if (typeof a === "number") return String(a).replace(".", ",");
  if (Array.isArray(a)) return a.join(", ");
  const parts: string[] = [];
  const archives = a.files.filter((f) => FORM_ARCHIVE_KEY.test(f)).length;
  const media = a.files.length - archives;
  if (media) parts.push(`${q.type === "video" ? "видео" : "фото"}: ${media}`);
  if (archives) parts.push(`архивов: ${archives}`);
  if (a.links.length) parts.push(a.links.join("\n"));
  return parts.join("\n");
}

export interface AnswerChange {
  question: FormQuestion;
  before: FormAnswer | undefined;
  after: FormAnswer | undefined;
}

/** Что автор изменил в ответах (№81): вопросы, где ответ другой; пустой — undefined. */
export function answerChanges(schema: FormSchema, before: FormAnswers, after: FormAnswers): AnswerChange[] {
  const value = (a: FormAnswer | undefined) => (isEmptyAnswer(a) ? undefined : a);
  return schema.questions
    .map((question) => ({
      question,
      before: value(before[question.id]),
      after: value(after[question.id]),
    }))
    .filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
}

// ---------------- Заявка ----------------

/** Статусы §8.2 (черновик хранится отдельно). Исполнение повышения — этап 8. */
export const SUBMISSION_STATUSES = [
  "pending",
  "taken",
  "revision",
  "approved",
  "rejected",
  "withdrawn",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export const SUBMISSION_STATUS_TITLE: Record<SubmissionStatus, string> = {
  pending: "Ожидает рассмотрения",
  taken: "На рассмотрении",
  revision: "На доработке",
  approved: "Одобрено",
  rejected: "Отклонено",
  withdrawn: "Отозвано",
};
export const isSubmissionStatus = (v: unknown): v is SubmissionStatus =>
  typeof v === "string" && (SUBMISSION_STATUSES as readonly string[]).includes(v);

/** Действия с заявкой. */
export type SubmissionAction =
  | "submit"
  | "edit"
  | "withdraw"
  | "take"
  | "takeover"
  | "release"
  | "approve"
  | "reject"
  | "return"
  | "resubmit"
  | "override";

export const SUBMISSION_ACTION_TITLE: Record<SubmissionAction, string> = {
  submit: "Подано",
  edit: "Изменено автором",
  withdraw: "Отозвано автором",
  take: "Взято на рассмотрение",
  takeover: "Перехвачено другим проверяющим",
  release: "Бронь снята",
  approve: "Одобрено",
  reject: "Отклонено",
  return: "Возвращено на доработку",
  resubmit: "Доработано и возвращено",
  override: "Решение изменено",
};

/**
 * Переходы §8.2: из какого статуса действие допустимо и куда ведёт. Кто может — решают права (emsCan)
 * и автор/проверяющий заявки; здесь только порядок статусов.
 */
export function nextStatus(
  from: SubmissionStatus,
  action: Exclude<SubmissionAction, "submit">,
  to?: "approved" | "rejected",
): SubmissionStatus | null {
  switch (action) {
    case "edit":
      return from === "pending" ? "pending" : null;
    case "withdraw":
      return from === "pending" ? "withdrawn" : null;
    case "take":
      return from === "pending" ? "taken" : null;
    case "takeover":
      return from === "taken" ? "taken" : null;
    case "release":
      return from === "taken" ? "pending" : null;
    case "approve":
      return from === "taken" ? "approved" : null;
    case "reject":
      return from === "taken" ? "rejected" : null;
    case "return":
      return from === "taken" ? "revision" : null;
    case "resubmit":
      return from === "revision" ? "taken" : null;
    case "override":
      return (from === "approved" || from === "rejected") && to && to !== from ? to : null;
  }
}

/**
 * Бронь на рассмотрении (Д3, решено 2026-12-04): 30 минут без решения — отчёт может перехватить другой
 * проверяющий; руководство снимает бронь сразу.
 */
export const SUBMISSION_TAKE_TIMEOUT_MS = 30 * 60 * 1000;

export const isTakeStale = (takenAt: Date | null, now = new Date()): boolean =>
  takenAt !== null && now.getTime() - takenAt.getTime() >= SUBMISSION_TAKE_TIMEOUT_MS;

/** Отказ и возврат — только с комментарием (приёмка 8); одобрение — можно без. */
export const DECISION_COMMENT_REQUIRED: Record<"approve" | "reject" | "return" | "override", boolean> = {
  approve: false,
  reject: true,
  return: true,
  override: true,
};
export const DECISION_COMMENT_MAX = 1000;

// ---------------- Discord ----------------

/** Цвет полосы embed — янтарный акцент дизайн-системы. */
const EMBED_COLOR = 0xe8a33d;

/**
 * Копия заявки в канал формы (§8.1 п. 6): ответы — полями, пустые необязательные не попадают
 * (приёмка 4). Файлы — числом и ссылкой на заявку. Анонимная — без автора и без ответов.
 */
export function submissionEmbed(input: {
  formTitle: string;
  number: number;
  link: string;
  anonymous: boolean;
  author: { name: string | null; staticId: string | null; discordId: string } | null;
  /** Отчёт на повышение: ранги подставил сайт. */
  rank?: { from: number; to: number } | null;
  schema: FormSchema;
  answers: FormAnswers;
}): OutboxMessage {
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  if (!input.anonymous && input.author) {
    const who = [input.author.name, input.author.staticId ? `Static ${input.author.staticId}` : null]
      .filter(Boolean)
      .join(" · ");
    fields.push({ name: "Автор", value: `${who ? `${who}\n` : ""}<@${input.author.discordId}>` });
    if (input.rank) fields.push({ name: "Ранг", value: `${input.rank.from} → ${input.rank.to}` });
    for (const q of input.schema.questions) {
      const a = input.answers[q.id];
      if (isEmptyAnswer(a) || !isQuestionVisible(input.schema, q, input.answers)) continue;
      fields.push({ name: q.title.slice(0, 256), value: answerText(q, a!).slice(0, 1024) });
    }
  }
  return {
    embeds: [
      {
        title: `${input.formTitle} · №${input.number}`.slice(0, 256),
        description: input.anonymous ? "Анонимное заявление: ответы — на сайте у проверяющих." : undefined,
        url: input.link,
        color: EMBED_COLOR,
        fields: fields.slice(0, 25),
      },
    ],
  };
}
