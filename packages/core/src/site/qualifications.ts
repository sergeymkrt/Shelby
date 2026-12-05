/**
 * Квалификация «Терапевт» (Д10; решено 2026-12-05, этап 10, часть 3).
 *
 * - Одна актуальная квалификация — «Терапевт» (Рекрутёр и Пилот — нет).
 * - Информационная страница — блоки ✎, их правит куратор PSID.
 * - Заявление и отчёт — стандартные формы по тексту Приложения А (отдел PSID, рассматривает куратор PSID
 *   и CD/DCD). Экзамен — поток экзаменов PSID (часть 1): «Терапевт» добавляет в список куратор.
 * - Выдают и отзывают куратор PSID и CD/DCD: запись, журнал выдачи и отзыва, уведомление. Роль Discord
 *   сайт не меняет: страница показывает расхождения записи и роли, роль выдают в Discord.
 */
import type { FormSchema } from "./forms";
import { presetEvidence as evidence, presetLine as line } from "./ranks";

export const QUALIFICATIONS = ["therapist"] as const;
export type Qualification = (typeof QUALIFICATIONS)[number];
export const QUALIFICATION_TITLE: Record<Qualification, string> = { therapist: "Терапевт" };
export const isQualification = (v: unknown): v is Qualification =>
  typeof v === "string" && (QUALIFICATIONS as readonly string[]).includes(v);

export const QUALIFICATION_LIMITS = { comment: 500, link: 300 } as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

/** Выдача: кому (сотрудник из списка), необязательная ссылка на заявление или результат экзамена, комментарий. */
export function checkQualificationGrant(
  raw: unknown,
  staff: ReadonlySet<string>,
): { userId: string; link: string; comment: string } | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const userId = typeof raw.userId === "string" ? raw.userId : "";
  if (!staff.has(userId)) return "Выберите сотрудника из списка.";
  const link = text(raw.link);
  if (link && !/^(https:\/\/\S{3,290}|\/\S{1,290})$/i.test(link))
    return "Ссылка — адрес вида https://… или путь сайта.";
  const comment = text(raw.comment);
  if (comment.length > QUALIFICATION_LIMITS.comment)
    return `Комментарий не длиннее ${QUALIFICATION_LIMITS.comment} знаков.`;
  return { userId, link, comment };
}

/** Отзыв — с причиной. */
export function checkQualificationRevoke(raw: unknown): string | { reason: string } {
  const reason = text(raw);
  if (!reason) return "Укажите причину отзыва.";
  if (reason.length > QUALIFICATION_LIMITS.comment)
    return `Причина не длиннее ${QUALIFICATION_LIMITS.comment} знаков.`;
  return { reason };
}

export interface QualificationFormPreset {
  slug: string;
  title: string;
  description: string;
  department: string;
  schema: FormSchema;
}

/**
 * Формы «Терапевта» из Приложения А. Как у стандартных отчётов: убраны имя, Static, Discord ID, ранг и
 * отдел — их подставляет сайт.
 */
export const QUALIFICATION_FORM_PRESETS: readonly QualificationFormPreset[] = [
  {
    slug: "therapist-application",
    title: "Заявление на получение квалификации «Терапевт»",
    description: "После одобрения запишитесь на устный экзамен PSID. Квалификацию выдаёт куратор PSID.",
    department: "PSID",
    schema: {
      questions: [
        {
          id: "experience",
          title: "Ваш опыт в выдаче медицинских справок",
          hint: "",
          required: true,
          showIf: null,
          type: "text",
          multiline: true,
          maxLength: 2000,
        },
        line("rules", "Ознакомлены ли вы с регламентом выдачи медицинских справок?", true),
        line("exam_ready", "Готовы ли вы пройти экзамен?", true),
      ],
    },
  },
  {
    slug: "therapist-report",
    title: "Отчёт по квалификации «Терапевт»",
    description: "Прикрепите доказательства проделанной работы — фото или ссылки.",
    department: "PSID",
    schema: { questions: [evidence("work", "Проделанная работа", true)] },
  },
];
