/**
 * Недельный график проверок PSID (Г4, Q10; решено 2026-12-05, этап 10, часть 2).
 *
 * - График сначала пустой. Куратор PSID добавляет проверку: день недели, время (МСК), фракция из
 *   справочника настройки, ответственный (сотрудник PSID из списка), заметка. Несколько проверок в день
 *   можно; правка и удаление действуют на будущие недели, проведённые остаются как были.
 * - Ответственному — личное уведомление при добавлении, изменении и удалении; в канал PSID (настройка) —
 *   пост с упоминанием роли PSID (настройка). Перед проверкой — напоминание ответственному и в канал.
 * - Результат: «Проведена» / «Не проведена», участники (сотрудники из списка), доказательства
 *   (обязательны, если проведена), комментарий (обязателен, если не проведена). Отмечают ответственный,
 *   HighStaff и куратор PSID, руководство — с начала проверки и до 14 дней после.
 * - График видят сотрудники PSID и руководство; результат — служебное действие ответственного.
 */
import type { FormMediaAnswer } from "./forms";

export const PSID_DEFAULT_FACTIONS = ["LSPD", "LSCSD", "FIB", "SANG", "GOV", "WN"] as const;

export const WEEKDAY_TITLE = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] as const;
export const WEEKDAY_FULL = [
  "",
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
] as const;

// ---------------- Настройки (Ж4) ----------------

export interface PsidRules {
  /** Справочник фракций. */
  factions: string[];
  /** Текстовый канал PSID для постов о графике и напоминаний; null — без постов. */
  channelId: string | null;
  /** Упоминать роль отдела PSID в постах. */
  mentionRole: boolean;
  /** За сколько минут напомнить о проверке; 0 — не напоминать. */
  remindMinutes: number;
  note: string;
}

export const PSID_LIMITS = {
  factions: 20,
  faction: 16,
  remindMinutes: 24 * 60,
  note: 1000,
  slotNote: 300,
  comment: 1000,
  participants: 30,
  photos: 200,
  videos: 10,
  links: 20,
  /** Отметить результат можно до 14 дней после начала. */
  resultDays: 14,
} as const;

export const DEFAULT_PSID_RULES: PsidRules = {
  factions: [...PSID_DEFAULT_FACTIONS],
  channelId: null,
  mentionRole: true,
  remindMinutes: 30,
  note: "",
};
/** Область в ems_norms (не длиннее 8 знаков). */
export const PSID_RULES_SCOPE = "PSIDCHK";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
const DISCORD_ID = /^\d{17,20}$/;

export function checkPsidRules(raw: unknown): PsidRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const factions = Array.isArray(raw.factions) ? [...new Set(raw.factions.map(text).filter(Boolean))] : [];
  if (!factions.length) return "Нужна хотя бы одна фракция.";
  if (factions.length > PSID_LIMITS.factions) return `Не больше ${PSID_LIMITS.factions} фракций.`;
  if (factions.some((f) => f.length > PSID_LIMITS.faction))
    return `Название фракции не длиннее ${PSID_LIMITS.faction} знаков.`;
  const channelId = typeof raw.channelId === "string" && raw.channelId ? raw.channelId : null;
  if (channelId !== null && !DISCORD_ID.test(channelId)) return "Выберите канал из списка.";
  const minutes = Number(raw.remindMinutes ?? 0);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > PSID_LIMITS.remindMinutes)
    return `Напоминание — целое число минут от 0 до ${PSID_LIMITS.remindMinutes}.`;
  const note = text(raw.note);
  if (note.length > PSID_LIMITS.note) return `Пояснение не длиннее ${PSID_LIMITS.note} знаков.`;
  return { factions, channelId, mentionRole: raw.mentionRole !== false, remindMinutes: minutes, note };
}

export function parsePsidRules(json: string | null | undefined): PsidRules {
  if (!json) return structuredClone(DEFAULT_PSID_RULES);
  try {
    const r = checkPsidRules(JSON.parse(json));
    return typeof r === "string" ? structuredClone(DEFAULT_PSID_RULES) : r;
  } catch {
    return structuredClone(DEFAULT_PSID_RULES);
  }
}

// ---------------- Время ----------------

const MSK_MS = 3 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
export const WEEK_MS = 7 * DAY_MS;

/** Понедельник 00:00 МСК недели, в которую попадает момент. */
export function mskWeekStart(at: Date): Date {
  const msk = new Date(at.getTime() + MSK_MS);
  const dow = (msk.getUTCDay() + 6) % 7;
  const monday = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate()) - dow * DAY_MS;
  return new Date(monday - MSK_MS);
}

/** Когда проверка слота идёт на неделе weekStart. */
export const slotAt = (slot: { weekday: number; minute: number }, weekStart: Date): Date =>
  new Date(weekStart.getTime() + (slot.weekday - 1) * DAY_MS + slot.minute * 60_000);

/** Ближайший раз не раньше from. */
export function nextSlotAt(slot: { weekday: number; minute: number }, from: Date): Date {
  const at = slotAt(slot, mskWeekStart(from));
  return at.getTime() >= from.getTime() ? at : new Date(at.getTime() + WEEK_MS);
}

export const minuteText = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** «Пн 18:00». */
export const slotText = (s: { weekday: number; minute: number }) =>
  `${WEEKDAY_TITLE[s.weekday]} ${minuteText(s.minute)}`;

/** Можно ли сейчас отметить результат раза at: с начала и до 14 дней после. */
export const resultOpen = (at: Date, now = new Date()) =>
  now.getTime() >= at.getTime() && now.getTime() - at.getTime() <= PSID_LIMITS.resultDays * DAY_MS;

// ---------------- Проверка ввода ----------------

export interface PsidSlotDraft {
  weekday: number;
  minute: number;
  faction: string;
  responsibleId: string;
  note: string;
}

/** Проверка в графике: день, время «ЧЧ:ММ» МСК, фракция из справочника, ответственный из списка. */
export function checkPsidSlot(
  raw: unknown,
  rules: PsidRules,
  staff: ReadonlySet<string>,
): PsidSlotDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const weekday = Number(raw.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) return "Выберите день недели.";
  const t = typeof raw.time === "string" ? /^(\d{2}):(\d{2})$/.exec(raw.time) : null;
  const h = t ? Number(t[1]) : NaN;
  const m = t ? Number(t[2]) : NaN;
  if (!t || h > 23 || m > 59) return "Укажите время ЧЧ:ММ.";
  const faction = text(raw.faction);
  if (!rules.factions.includes(faction)) return "Выберите фракцию из справочника.";
  const responsibleId = typeof raw.responsibleId === "string" ? raw.responsibleId : "";
  if (!DISCORD_ID.test(responsibleId) || !staff.has(responsibleId))
    return "Выберите ответственного из списка.";
  const note = text(raw.note);
  if (note.length > PSID_LIMITS.slotNote) return `Заметка не длиннее ${PSID_LIMITS.slotNote} знаков.`;
  return { weekday, minute: h * 60 + m, faction, responsibleId, note };
}

export interface PsidResultDraft {
  conducted: boolean;
  participants: string[];
  comment: string;
  evidence: FormMediaAnswer;
}

/** Результат: проведена — нужны доказательства; не проведена — причина. Участники — сотрудники из списка. */
export function checkPsidResult(
  raw: unknown,
  staff: ReadonlySet<string>,
  mediaKey: RegExp,
): PsidResultDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (typeof raw.conducted !== "boolean") return "Выберите: проведена или нет.";
  const participants = Array.isArray(raw.participants)
    ? [...new Set(raw.participants.filter((x): x is string => typeof x === "string"))]
    : [];
  if (participants.length > PSID_LIMITS.participants)
    return `Не больше ${PSID_LIMITS.participants} участников.`;
  if (participants.some((p) => !staff.has(p))) return "Участники — сотрудники из списка.";
  const comment = text(raw.comment);
  if (comment.length > PSID_LIMITS.comment) return `Комментарий не длиннее ${PSID_LIMITS.comment} знаков.`;
  if (!raw.conducted && !comment) return "Напишите, почему проверка не проведена.";
  const v = isObj(raw.evidence) ? raw.evidence : {};
  const files = Array.isArray(v.files) ? [...new Set(v.files.filter((x) => typeof x === "string"))] : [];
  const links = Array.isArray(v.links) ? [...new Set(v.links.map(text).filter(Boolean))] : [];
  const videos = files.filter((f) => /\.(mp4|webm|mov)$/.test(f)).length;
  if (files.length - videos > PSID_LIMITS.photos) return `Не больше ${PSID_LIMITS.photos} фото.`;
  if (videos > PSID_LIMITS.videos) return `Не больше ${PSID_LIMITS.videos} видео.`;
  if (links.length > PSID_LIMITS.links) return `Не больше ${PSID_LIMITS.links} ссылок.`;
  if (files.some((f) => !mediaKey.test(f))) return "Файл не найден: загрузите его заново.";
  if (links.some((l) => !/^https:\/\/\S{3,490}$/i.test(l))) return "Ссылка — адрес вида https://…";
  if (raw.conducted && !files.length && !links.length)
    return "Приложите доказательства: фото, видео или ссылку.";
  return { conducted: raw.conducted, participants, comment, evidence: { files, links } };
}

export const psidCheckActionKey = (slotId: number, at: Date): string => `psid:${slotId}:${at.getTime()}`;
