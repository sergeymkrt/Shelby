import { type FormAnswers, type FormQuestion, type FormSchema, formFileKindOf } from "./forms";
import { presetEvidence as evidence, presetLine as line } from "./ranks";

/**
 * Проверка отчётов (Д3, Д4, §9.1) и недельники (§11.2). Проверяющий оценивает каждое доказательство
 * 👍/👎: файлы фото и видео и ссылки рядом с ними. Отклонённое остаётся в отчёте и видно автору.
 */

export type EvidenceKind = "photo" | "video" | "archive" | "link";

/**
 * Пачка доказательств одним пунктом: ссылка (на папку, альбом, видео) или архив. Её оценивают целиком и
 * указывают, сколько действий в ней засчитано; отдельные фото и видео — по одному действию.
 */
export const isEvidenceBundle = (kind: EvidenceKind): boolean => kind === "link" || kind === "archive";

/** Сколько действий можно засчитать в одной ссылке или архиве. */
export const EVIDENCE_COUNT_MAX = 500;

/** Число действий пачки: целое 1–500, иначе null. */
export function parseEvidenceCount(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= EVIDENCE_COUNT_MAX ? n : null;
}

export interface EvidenceItem {
  /** Ключ оценки: ключ файла в бакете или `link:<вопрос>:<номер>`. */
  id: string;
  questionId: string;
  questionTitle: string;
  kind: EvidenceKind;
  /** Ключ файла или адрес ссылки. */
  src: string;
}

/** Все доказательства заявки по порядку вопросов формы. */
export function evidenceItems(schema: FormSchema, answers: FormAnswers): EvidenceItem[] {
  const out: EvidenceItem[] = [];
  for (const q of schema.questions) {
    if (q.type !== "photo" && q.type !== "video") continue;
    const a = answers[q.id];
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    for (const key of a.files)
      out.push({
        id: key,
        questionId: q.id,
        questionTitle: q.title,
        kind: formFileKindOf(key) === "archive" ? "archive" : q.type,
        src: key,
      });
    a.links.forEach((url, i) =>
      out.push({ id: `link:${q.id}:${i}`, questionId: q.id, questionTitle: q.title, kind: "link", src: url }),
    );
  }
  return out;
}

export const EVIDENCE_VERDICTS = ["up", "down"] as const;
export type EvidenceVerdict = (typeof EVIDENCE_VERDICTS)[number];
export const isEvidenceVerdict = (v: unknown): v is EvidenceVerdict => v === "up" || v === "down";

export interface EvidenceTally {
  total: number;
  up: number;
  down: number;
  unrated: number;
  /** Засчитанные действия: отдельный файл — одно, ссылка или архив — сколько указал проверяющий. */
  actions: number;
  /** Засчитано действий по вопросам: id вопроса → число. */
  byQuestion: Record<string, number>;
}

/** Сколько действий у засчитанного пункта: у пачки — указанное проверяющим (по умолчанию одно). */
const actionsOf = (it: EvidenceItem, counts?: ReadonlyMap<string, number>) =>
  isEvidenceBundle(it.kind) ? (counts?.get(it.id) ?? 1) : 1;

/** Счётчики альбома; оценки чужих доказательств (после правки автором) не считаются. */
export function tallyEvidence(
  items: EvidenceItem[],
  ratings: ReadonlyMap<string, EvidenceVerdict>,
  counts?: ReadonlyMap<string, number>,
): EvidenceTally {
  const t: EvidenceTally = { total: items.length, up: 0, down: 0, unrated: 0, actions: 0, byQuestion: {} };
  for (const it of items) {
    const v = ratings.get(it.id);
    if (v === "up") {
      const n = actionsOf(it, counts);
      t.up++;
      t.actions += n;
      t.byQuestion[it.questionId] = (t.byQuestion[it.questionId] ?? 0) + n;
    } else if (v === "down") t.down++;
    else t.unrated++;
  }
  return t;
}

export interface EvidencePoints {
  /** Есть ли у формы веса: без них баллы не считаются. */
  weighted: boolean;
  /** Все доказательства × вес — до проверки. */
  preliminary: number;
  /** Засчитанные × вес. */
  confirmed: number;
}

/**
 * Баллы отчёта (§9.1): действия × вес вопроса. Предварительно — по всем файлам и ссылкам (ссылка или архив —
 * одно действие, пока проверяющий не указал число), итог — только по засчитанным; отклонённые из баллов
 * исключаются, но остаются в отчёте.
 */
export function evidencePoints(
  schema: FormSchema,
  items: EvidenceItem[],
  ratings: ReadonlyMap<string, EvidenceVerdict>,
  counts?: ReadonlyMap<string, number>,
): EvidencePoints {
  const weights = new Map<string, number>();
  for (const q of schema.questions)
    if ((q.type === "photo" || q.type === "video") && q.weight !== null && q.weight !== undefined)
      weights.set(q.id, q.weight);
  let preliminary = 0;
  let confirmed = 0;
  for (const it of items) {
    const w = weights.get(it.questionId) ?? 0;
    const n = actionsOf(it, counts);
    preliminary += w * n;
    if (ratings.get(it.id) === "up") confirmed += w * n;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { weighted: weights.size > 0, preliminary: round(preliminary), confirmed: round(confirmed) };
}

export const EVIDENCE_REASON_MAX = 300;

// ---------------- Команда кадрового бота ----------------

/** §9.2, решено 2026-12-04: как в ТЗ, значения без скобок. Сайт её не выполняет — только для копирования. */
export function promotionCommand(p: { discordId: string; from: number; to: number; link: string }): string {
  return `/повышение пользователь: <@${p.discordId}> был: ${p.from} стал: ${p.to} причина: ${p.link}`;
}

// ---------------- Недельники ----------------

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Окно недельника по МСК: четверг 00:00 — суббота 23:59 (В1). Возвращает начало и конец окна этой
 * недели (ПН–ВС) в UTC. Вне окна подать можно, но отчёт помечается «Поздно» (решено 2026-12-04).
 */
export function weeklyWindow(now = new Date()): { start: Date; end: Date } {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS);
  const dow = (msk.getUTCDay() + 6) % 7; // 0 — понедельник
  const monday = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate()) - dow * DAY_MS;
  const start = monday + 3 * DAY_MS - MSK_OFFSET_MS;
  return { start: new Date(start), end: new Date(start + 3 * DAY_MS) };
}

export const isWeeklyLate = (now = new Date()): boolean => {
  const { start, end } = weeklyWindow(now);
  return now.getTime() < start.getTime() || now.getTime() >= end.getTime();
};

/** Недельник старшего состава (High Staff, от Dep Head) — форма без отдела. */
export const isSeniorWeekly = (department: string): boolean => department === "";

/**
 * Сроки недельника этой недели (№127, решено 2026-12-09). Основной состав: ЧТ 00:00 — СБ 23:59, в остальное
 * время форма закрыта. Старший состав: ЧТ 00:00 — ВС 08:00, с 08:00 до 23:59 воскресенья — «Поздно», потом
 * закрыта.
 */
export interface WeeklyTerms {
  start: Date;
  /** До этого момента — в срок. */
  due: Date;
  /** С этого момента не принимается (до `start` — тоже). Между `due` и `close` — «Поздно». */
  close: Date;
}

export function weeklyTerms(department: string, now = new Date()): WeeklyTerms {
  const { start, end } = weeklyWindow(now);
  if (!isSeniorWeekly(department)) return { start, due: end, close: end };
  const sunday = start.getTime() + 3 * DAY_MS;
  return { start, due: new Date(sunday + 8 * 60 * 60 * 1000), close: new Date(sunday + DAY_MS) };
}

/** closed — вне срока, форма не принимает недельник. */
export type WeeklyState = "open" | "late" | "closed";

export function weeklyState(department: string, now = new Date()): WeeklyState {
  const t = weeklyTerms(department, now);
  const at = now.getTime();
  if (at < t.start.getTime() || at >= t.close.getTime()) return "closed";
  return at < t.due.getTime() ? "open" : "late";
}

export interface WeeklyFormPreset {
  slug: string;
  title: string;
  description: string;
  /** Отдел формы; у High Staff — пусто, как у общих форм. */
  department: string;
  schema: FormSchema;
}

const WEEKLY_DESCRIPTION =
  "Недельник подаётся с четверга 00:00 по субботу 23:59 МСК, в другое время форма закрыта. Прикрепите доказательства к каждому пункту — фото или ссылки.";

const SENIOR_WEEKLY_DESCRIPTION =
  "Недельник старшего состава подаётся с четверга 00:00 по воскресенье 08:00 МСК; с 08:00 до 23:59 воскресенья — с отметкой «Поздно», потом не принимается. Прикрепите доказательства к каждому пункту — фото или ссылки.";

const multiline = (id: string, title: string): FormQuestion => ({
  id,
  title,
  hint: "",
  required: false,
  showIf: null,
  type: "text",
  multiline: true,
  maxLength: 2000,
});

const number = (id: string, title: string, required: boolean): FormQuestion => ({
  id,
  title,
  hint: "",
  required,
  showIf: null,
  type: "number",
  min: 0,
  max: null,
  integer: true,
});

/**
 * Недельники из Приложения А (у IN недельника нет). Как у формы повышения: убраны имя, Static, Discord ID
 * и ранг — их подставляет сайт; дата зачисления оставлена. «Указать баллы» оставлены, как в источнике:
 * нормативы и автоматический подсчёт — позже (Ж4).
 */
export const WEEKLY_FORM_PRESETS: readonly WeeklyFormPreset[] = [
  {
    slug: "pm-weekly",
    title: "Еженедельный отчёт | PM",
    description: WEEKLY_DESCRIPTION,
    department: "PM",
    schema: {
      questions: [
        evidence("pills_elsh", "Выданные таблетки | ELSH", true),
        evidence("pills_sandy_paleto", "Выданные таблетки | Sandy Shores / Paleto Bay", true),
        evidence("vaccines_elsh", "Сделанные вакцины | ELSH", true),
        evidence("vaccines_sandy_paleto", "Сделанные вакцины | Sandy Shores / Paleto Bay", true),
        evidence("fa_day", "Оказание ПМП | День", true),
        evidence("fa_night", "Оказание ПМП | Ночь", true),
        line("points", "Общее количество баллов", true),
      ],
    },
  },
  {
    slug: "di-weekly",
    title: "Недельный отчёт | DI",
    description: WEEKLY_DESCRIPTION,
    department: "DI",
    schema: {
      questions: [
        evidence("accepted", "Принятые кандидаты", false),
        evidence("rejected", "Отклонённые кандидаты", false),
        evidence("gov_wave_lead", "Проведение гос. волны", false),
        evidence("gov_wave_join", "Участие в гос. волне", false),
        evidence("intern_exams", "Проведение экзамена интернам", false),
        evidence("intern_reports", "Проверка отчётов на повышение у интернов", false),
        multiline("extra", "Доп. активность"),
        number("points", "Количество набранных баллов", false),
        number("full_weeks", "Количество ПОЛНЫХ недель в организации", true),
      ],
    },
  },
  {
    slug: "psid-weekly",
    title: "Недельный отчёт | PSID",
    description: WEEKLY_DESCRIPTION,
    department: "PSID",
    schema: {
      questions: [
        line("joined_at", "Дата зачисления в ряды EMS", true),
        evidence("pills_elsh", "Таблетки | ELSH", true),
        evidence("pills_sandy_paleto", "Таблетки | Sandy Shores / Paleto Bay", true),
        evidence("fa_day", "ПМП | День", true),
        evidence("fa_night", "ПМП | Ночь", true),
        evidence("vaccines_elsh", "Вакцины | ELSH", true),
        evidence("vaccines_sandy_paleto", "Вакцины | Sandy Shores / Paleto Bay", true),
        evidence("med_certs_elsh", "Медицинские справки | ELSH", true),
        evidence("med_certs_sandy_paleto", "Медицинские справки | Sandy Shores / Paleto Bay", true),
        evidence("checks", "Участие в проверках / приёмы психолога / освидетельствование", true),
        line("points", "Общее количество баллов (бонусы)", true),
      ],
    },
  },
  {
    slug: "had-weekly",
    title: "Еженедельный отчёт | HAD",
    description: WEEKLY_DESCRIPTION,
    department: "HAD",
    schema: {
      questions: [
        evidence("absences", "Отсмотренных перерывов / отпусков", false),
        evidence("reprimands", "Выданных выговоров", false),
        evidence("radio_checks", "Проверка рации / прогулов", false),
        evidence("duty", "Дежурств ELSH / SH / PB", false),
        evidence("briefing_help", "Помощь в проведении брифинга", false),
        multiline("other", "Прочее"),
        evidence("other_evidence", "Прочее — доказательства", false),
      ],
    },
  },
  {
    slug: "high-staff-weekly",
    title: "Еженедельный отчёт | High Staff",
    description: SENIOR_WEEKLY_DESCRIPTION,
    department: "",
    schema: {
      questions: [
        line("joined_at", "Дата вступления в EMS", true),
        evidence("work", "Ваша проделанная работа", true),
      ],
    },
  },
];
