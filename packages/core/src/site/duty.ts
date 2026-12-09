/**
 * Дежурства (Д9, Q06; решено 2026-12-05, этап 10, часть 3).
 *
 * - Сотрудник сам нажимает «Начать»: тип — ПМП (без больницы, решено 2026-12-07) или больница (ELSH, Sandy Shores,
 *   Paleto Bay),
 *   потом «Завершить». Присутствие не проверяется. Одновременно — одно дежурство у человека.
 * - Забытое дежурство бот EMS закрывает сам через N часов (настройка, по умолчанию 6) с пометкой.
 * - Время исправляют HAD и HighStaff отдела сотрудника — с причиной, в журнал.
 * - Часы за неделю недельника видны в карточке проверки недельника (Д4); в ответы формы не подставляются.
 * - На главной EMS — кто сейчас дежурит в каждой больнице.
 */
import { parseMskLocal } from "./absences";

export const DUTY_HOSPITALS = ["elsh", "sandy", "paleto"] as const;
export type DutyHospital = (typeof DUTY_HOSPITALS)[number];
export const DUTY_HOSPITAL_TITLE: Record<DutyHospital, string> = {
  elsh: "ELSH",
  sandy: "Sandy Shores",
  paleto: "Paleto Bay",
};
export const isDutyHospital = (v: unknown): v is DutyHospital =>
  typeof v === "string" && (DUTY_HOSPITALS as readonly string[]).includes(v);

export const DUTY_KINDS = ["fa", "hospital"] as const;
export type DutyKind = (typeof DUTY_KINDS)[number];
export const DUTY_KIND_TITLE: Record<DutyKind, string> = { fa: "ПМП", hospital: "Больница" };
export const isDutyKind = (v: unknown): v is DutyKind =>
  typeof v === "string" && (DUTY_KINDS as readonly string[]).includes(v);

/** Где и какое дежурство: «ПМП», «ELSH · Больница»; у старых ПМП больница записана — «ELSH · ПМП». */
export function dutyTitle(d: { hospital: string; kind: string }): string {
  const kind = isDutyKind(d.kind) ? DUTY_KIND_TITLE[d.kind] : d.kind;
  const place = isDutyHospital(d.hospital) ? DUTY_HOSPITAL_TITLE[d.hospital] : d.hospital;
  return [place, kind].filter(Boolean).join(" · ");
}

// ---------------- Настройки (Ж4) ----------------

export interface DutyRules {
  /** Через сколько часов бот закрывает забытое дежурство. */
  autoCloseHours: number;
  note: string;
}
export const DUTY_LIMITS = { autoCloseHours: 24, note: 1000, reason: 500, maxHours: 24 } as const;
export const DEFAULT_DUTY_RULES: DutyRules = { autoCloseHours: 6, note: "" };
/** Область в ems_norms (не длиннее 8 знаков). */
export const DUTY_RULES_SCOPE = "DUTY";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

export function checkDutyRules(raw: unknown): DutyRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const hours = Number(raw.autoCloseHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > DUTY_LIMITS.autoCloseHours)
    return `Автозакрытие — целое число часов от 1 до ${DUTY_LIMITS.autoCloseHours}.`;
  const note = text(raw.note);
  if (note.length > DUTY_LIMITS.note) return `Пояснение не длиннее ${DUTY_LIMITS.note} знаков.`;
  return { autoCloseHours: hours, note };
}

export function parseDutyRules(json: string | null | undefined): DutyRules {
  if (!json) return { ...DEFAULT_DUTY_RULES };
  try {
    const r = checkDutyRules(JSON.parse(json));
    return typeof r === "string" ? { ...DEFAULT_DUTY_RULES } : r;
  } catch {
    return { ...DEFAULT_DUTY_RULES };
  }
}

// ---------------- Проверка ввода ----------------

/** Начало дежурства. ПМП — без больницы (hospital пустой). */
export function checkDutyStart(raw: unknown): { hospital: DutyHospital | ""; kind: DutyKind } | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (!isDutyKind(raw.kind)) return "Выберите тип: ПМП или больница.";
  if (raw.kind === "fa") return { hospital: "", kind: "fa" };
  if (!isDutyHospital(raw.hospital)) return "Выберите больницу.";
  return { hospital: raw.hospital, kind: raw.kind };
}

export interface DutyFix {
  startedAt: Date;
  endedAt: Date;
  reason: string;
}

/** Исправление времени: начало и конец МСК, конец позже начала, не дольше 24 часов, не в будущем; причина. */
export function checkDutyFix(raw: unknown, now = new Date()): DutyFix | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const startedAt = parseMskLocal(raw.startedAt);
  const endedAt = parseMskLocal(raw.endedAt);
  if (!startedAt || !endedAt) return "Укажите начало и конец по МСК.";
  if (endedAt.getTime() <= startedAt.getTime()) return "Конец должен быть позже начала.";
  if (endedAt.getTime() - startedAt.getTime() > DUTY_LIMITS.maxHours * 3_600_000)
    return `Дежурство не длиннее ${DUTY_LIMITS.maxHours} часов.`;
  if (endedAt.getTime() > now.getTime() + 60_000) return "Конец ещё не наступил.";
  const reason = text(raw.reason);
  if (!reason) return "Укажите причину исправления.";
  if (reason.length > DUTY_LIMITS.reason) return `Причина не длиннее ${DUTY_LIMITS.reason} знаков.`;
  return { startedAt, endedAt, reason };
}

/** Причина снятия с дежурства (№117): обязательна. */
export function checkDutyStop(raw: unknown): { reason: string } | string {
  const reason = text(isObj(raw) ? raw.reason : raw);
  if (!reason) return "Укажите причину.";
  if (reason.length > DUTY_LIMITS.reason) return `Причина не длиннее ${DUTY_LIMITS.reason} знаков.`;
  return { reason };
}

// ---------------- Подсчёт ----------------

/** Минуты дежурств внутри окна [start, end); идущее считается до now. */
export function dutyMinutes(
  rows: readonly { startedAt: Date; endedAt: Date | null }[],
  window: { start: Date; end: Date },
  now = new Date(),
): number {
  let ms = 0;
  for (const r of rows) {
    const from = Math.max(r.startedAt.getTime(), window.start.getTime());
    const to = Math.min((r.endedAt ?? now).getTime(), window.end.getTime());
    if (to > from) ms += to - from;
  }
  return Math.floor(ms / 60_000);
}

/** «5 ч 07 мин». */
export const minutesText = (m: number) =>
  m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, "0")} мин`;
