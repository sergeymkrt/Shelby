/**
 * §9.6 «Учёт действий HighStaff и инструкторов»: журнал служебных действий (`performed_action`).
 * Сайт пишет действие сам, в той же транзакции, что и решение: проверка отчёта или заявки, изменение
 * решения старшим, выдача и смена ранга, взыскания. Остальные типы (экзамены, отсутствия, брифинги)
 * добавятся со своими этапами. Недельник показывает действия автора за свою неделю (ПН–ВС МСК).
 */
import { weeklyWindow } from "./reports";

export const EMS_ACTION_KINDS = [
  "report_review",
  "form_review",
  "decision_override",
  "rank_promote",
  "rank_assign",
  "punishment_draft",
  "punishment_decision",
  "punishment_request",
  "absence_review",
  "work_review",
  "work_request",
  "briefing",
  "exam_result",
  "psid_check",
  "staff_event",
  "hs_help",
] as const;
export type EmsActionKind = (typeof EMS_ACTION_KINDS)[number];

export const EMS_ACTION_KIND_TITLE: Record<EmsActionKind, string> = {
  report_review: "Проверка отчёта",
  form_review: "Рассмотрение заявки",
  decision_override: "Изменение решения",
  rank_promote: "Исполнение повышения",
  rank_assign: "Кадровое назначение",
  punishment_draft: "Заявка на взыскание",
  punishment_decision: "Решение по взысканию",
  punishment_request: "Отработка или обжалование",
  absence_review: "Решение по отсутствию",
  work_review: "Проверка отчёта о работе",
  work_request: "Запрос проделанной работы",
  briefing: "Брифинг",
  exam_result: "Проведение экзамена или лекции",
  psid_check: "Проверка PSID",
  staff_event: "Кадровое действие",
  hs_help: "Помощь старшего состава",
};

export const isEmsActionKind = (v: unknown): v is EmsActionKind =>
  typeof v === "string" && (EMS_ACTION_KINDS as readonly string[]).includes(v);

/** Итог действия: решение по заявке или смена ранга. */
export const EMS_ACTION_RESULT_TITLE: Record<string, string> = {
  approved: "принят",
  rejected: "отклонён",
  revision: "на доработку",
  cancelled: "отменён",
  grant: "выдан ранг",
  up: "повышение",
  down: "понижение",
  pending: "на одобрении",
  issued: "выдано",
  annulled: "аннулировано",
  worked_off: "отработано",
  agreed: "согласовано",
  requested: "запрошено",
  created: "создан",
  passed: "сдан",
  failed: "не сдан",
  conducted: "проведена",
  not_conducted: "не проведена",
  transfer: "перевод",
  transfer_out: "перевод из EMS",
  appoint: "назначение",
  remove: "снятие",
};

/**
 * Уникальный объект решения по заявке. Круг — сколько раз автор вернул её после доработки: решение
 * по доработанной заявке — новое действие, а отклонённая или возвращённая не теряет прежнее.
 */
export const submissionActionKey = (submissionId: number, round: number): string =>
  `submission:${submissionId}:${round}`;

export const rankActionKey = (historyId: number): string => `rank:${historyId}`;
export const punishmentActionKey = (id: number): string => `punishment:${id}`;
/** Решение по отсутствию; продление — отдельный объект. */
export const absenceActionKey = (id: number, part = ""): string => `absence:${id}${part ? `:${part}` : ""}`;
export const punishmentRequestActionKey = (id: number): string => `punishment-request:${id}`;

/** Вид действия по смене ранга: повышение уже выданного ранга — исполнение, иначе назначение. */
export function rankActionKind(from: number | null, to: number): { kind: EmsActionKind; result: string } {
  if (from === null) return { kind: "rank_assign", result: "grant" };
  return to > from ? { kind: "rank_promote", result: "up" } : { kind: "rank_assign", result: "down" };
}

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export interface ActionWeek {
  /** Понедельник 00:00 МСК, в UTC. */
  start: Date;
  /** Следующий понедельник 00:00 МСК. */
  end: Date;
  /** Понедельник по МСК, «2026-11-30»: для адреса страницы. */
  key: string;
}

const weekFromStart = (start: number): ActionWeek => ({
  start: new Date(start),
  end: new Date(start + WEEK_MS),
  key: new Date(start + MSK_OFFSET_MS).toISOString().slice(0, 10),
});

/** Неделя (ПН–ВС МСК), в которую попадает момент. */
export function actionWeek(at: Date): ActionWeek {
  // Окно недельника начинается в четверг этой недели: понедельник — на три дня раньше.
  return weekFromStart(weeklyWindow(at).start.getTime() - 3 * DAY_MS);
}

/** Соседняя неделя: -1 — прошлая, 1 — следующая. */
export const shiftActionWeek = (w: ActionWeek, by: number): ActionWeek =>
  weekFromStart(w.start.getTime() + by * WEEK_MS);

/** Неделя по ключу из адреса («2026-11-30» — любой день недели); неверный — null. */
export function parseActionWeek(key: unknown): ActionWeek | null {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const t = Date.parse(`${key}T12:00:00+03:00`);
  return Number.isNaN(t) ? null : actionWeek(new Date(t));
}

/**
 * За какую неделю недельник: поданный в окно (ЧТ–СБ) или позже в ту же неделю — за эту; поданный
 * в ПН–СР с отметкой «Поздно» — за прошлую.
 */
export function weeklyReportWeek(submittedAt: Date): ActionWeek {
  const week = actionWeek(submittedAt);
  return submittedAt.getTime() < weeklyWindow(submittedAt).start.getTime() ? shiftActionWeek(week, -1) : week;
}

export interface ActionCountable {
  kind: string;
  cancelledAt: Date | null;
}

/** Сколько действий каждого вида засчитано (без отменённых). */
export function countActions(rows: readonly ActionCountable[]): Map<EmsActionKind, number> {
  const out = new Map<EmsActionKind, number>();
  for (const r of rows)
    if (!r.cancelledAt && isEmsActionKind(r.kind)) out.set(r.kind, (out.get(r.kind) ?? 0) + 1);
  return out;
}
