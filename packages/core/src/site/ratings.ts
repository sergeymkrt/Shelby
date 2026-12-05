/**
 * Д7 «Рейтинги, премии, доска почёта» и В6 (решено 2026-12-05, этап 11, часть 2).
 *
 * - Рейтинг отдела за неделю (ПН–ВС МСК) — по принятым недельникам этой недели: баллы — засчитанные
 *   доказательства × вес вопроса, действия — число засчитанных доказательств. Без принятого недельника —
 *   0 баллов и без места. Равные баллы — общее место (1, 2, 2, 4); при ничьей решает человек.
 * - Премии: руководство всегда; HighStaff — если недельник принят или занял первое место в отделе на
 *   прошлой неделе; остальные — лучшие по рейтингу отдела в пределах мест, которые руководство задаёт
 *   для каждого отдела. Ничья на границе мест не решается сама — люди помечаются, решает руководство.
 *   Руководство добавляет и убирает людей вручную с причиной и утверждает список.
 * - Экспорт — строка на человека: «Имя Фамилия;Статик;Ранг;Полных недель во фракции». Недели — от даты
 *   входа на сервер EMS или от даты, заданной руководством (дальше +1 каждую неделю сама).
 * - Доска почёта: куратор отдела выбирает сотрудника из рейтинга прошедшей недели, фото и описание.
 */
import { type EmsDepartment, EMS_DEPARTMENTS, isEmsDepartment } from "./ems-roles";

export const RATING_LIMITS = { places: 50, reason: 300, honorDescription: 300, weeks: 2000 } as const;
const WEEK_MS = 7 * 24 * 3_600_000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

// ---------------- Рейтинг ----------------

export interface RatingRow {
  userId: string;
  /** Баллы принятого недельника; null — принятого недельника нет. */
  points: number | null;
  /** Засчитанные доказательства. */
  actions: number;
}

/**
 * Места: по баллам сверху вниз, равные — общее место (1, 2, 2, 4). Без принятого недельника — без места,
 * внизу. Порядок внутри — как пришли (вызывающий сортирует по имени).
 */
export function rankRating<T extends RatingRow>(rows: readonly T[]): (T & { place: number | null })[] {
  const scored = rows.filter((r) => r.points !== null).sort((a, b) => b.points! - a.points!);
  const out: (T & { place: number | null })[] = [];
  let place = 0;
  scored.forEach((r, i) => {
    if (i === 0 || r.points !== scored[i - 1]!.points) place = i + 1;
    out.push({ ...r, place });
  });
  for (const r of rows) if (r.points === null) out.push({ ...r, place: null });
  return out;
}

// ---------------- Премии ----------------

export type PremiumPlaces = Partial<Record<EmsDepartment, number>>;

/** Места по отделам: целые 0…50. */
export function checkPremiumPlaces(raw: unknown): PremiumPlaces | string {
  if (!isObj(raw)) return "Места не прочитаны.";
  const out: PremiumPlaces = {};
  for (const d of EMS_DEPARTMENTS) {
    const v = raw[d];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > RATING_LIMITS.places)
      return `Мест в ${d} — целое число от 0 до ${RATING_LIMITS.places}.`;
    if (n) out[d] = n;
  }
  return out;
}

export const parsePremiumPlaces = (json: string | null | undefined): PremiumPlaces => {
  try {
    const r = checkPremiumPlaces(JSON.parse(json ?? "{}"));
    return typeof r === "string" ? {} : r;
  } catch {
    return {};
  }
};

export const PREMIUM_CATEGORIES = ["leadership", "highstaff", "department", "manual"] as const;
export type PremiumCategory = (typeof PREMIUM_CATEGORIES)[number];
export const PREMIUM_CATEGORY_TITLE: Record<PremiumCategory, string> = {
  leadership: "Руководство",
  highstaff: "HighStaff",
  department: "По рейтингу отдела",
  manual: "Добавлен вручную",
};

export interface PremiumPerson {
  userId: string;
  leadership: boolean;
  highStaff: boolean;
  departments: readonly EmsDepartment[];
  /** Недельник этой недели принят. */
  weeklyApproved: boolean;
  /** Первое место в отделе на прошлой неделе. */
  prevFirst: boolean;
}

export interface PremiumPick {
  userId: string;
  category: PremiumCategory;
  /** Почему попал: «недельник принят», «PM, 2 место», причина ручного добавления. */
  note: string;
  department: EmsDepartment | null;
}

export interface PremiumTie {
  department: EmsDepartment;
  place: number;
  /** Сколько мест осталось на эту группу. */
  left: number;
  userIds: string[];
}

/**
 * Автосписок премий недели. ratings — рейтинг каждого отдела с местами (`rankRating`). Ничья на границе
 * мест — в ties, в список не попадает: решает руководство (добавить вручную).
 */
export function autoPremiums(
  people: readonly PremiumPerson[],
  ratings: ReadonlyMap<EmsDepartment, readonly (RatingRow & { place: number | null })[]>,
  places: PremiumPlaces,
): { picks: PremiumPick[]; ties: PremiumTie[] } {
  const byId = new Map(people.map((p) => [p.userId, p]));
  const picks: PremiumPick[] = [];
  const taken = new Set<string>();
  const add = (p: PremiumPick) => {
    if (taken.has(p.userId)) return;
    taken.add(p.userId);
    picks.push(p);
  };
  for (const p of people)
    if (p.leadership) add({ userId: p.userId, category: "leadership", note: "всегда", department: null });
  for (const p of people)
    if (!p.leadership && p.highStaff && (p.weeklyApproved || p.prevFirst))
      add({
        userId: p.userId,
        category: "highstaff",
        note: p.weeklyApproved ? "недельник принят" : "1 место прошлой недели",
        department: null,
      });
  const ties: PremiumTie[] = [];
  for (const d of EMS_DEPARTMENTS) {
    const n = places[d] ?? 0;
    if (!n) continue;
    const rows = (ratings.get(d) ?? []).filter((r) => {
      const p = byId.get(r.userId);
      return (
        r.place !== null && (r.points ?? 0) > 0 && p && !p.leadership && !p.highStaff && !taken.has(r.userId)
      );
    });
    let left = n;
    for (let i = 0; i < rows.length && left > 0;) {
      const place = rows[i]!.place!;
      const group = rows.filter((r) => r.place === place);
      if (group.length <= left) {
        for (const r of group)
          add({ userId: r.userId, category: "department", note: `${d}, ${place} место`, department: d });
        left -= group.length;
      } else {
        ties.push({ department: d, place, left, userIds: group.map((r) => r.userId) });
        left = 0;
      }
      i += group.length;
    }
  }
  return { picks, ties };
}

export const PREMIUM_OVERRIDE_ACTIONS = ["add", "remove"] as const;
export type PremiumOverrideAction = (typeof PREMIUM_OVERRIDE_ACTIONS)[number];

export interface PremiumOverride {
  userId: string;
  action: PremiumOverrideAction;
  reason: string;
}

/** Ручные исключения: убрать — из автосписка, добавить — в конец с причиной. */
export function applyPremiumOverrides(
  picks: readonly PremiumPick[],
  overrides: readonly PremiumOverride[],
): PremiumPick[] {
  const removed = new Set(overrides.filter((o) => o.action === "remove").map((o) => o.userId));
  const out = picks.filter((p) => !removed.has(p.userId));
  const have = new Set(out.map((p) => p.userId));
  for (const o of overrides)
    if (o.action === "add" && !have.has(o.userId)) {
      out.push({ userId: o.userId, category: "manual", note: o.reason, department: null });
      have.add(o.userId);
    }
  return out;
}

/** Ручное исключение из формы: сотрудник из списка, действие, причина обязательна. */
export function checkPremiumOverride(raw: unknown, staff: ReadonlySet<string>): PremiumOverride | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const userId = typeof raw.userId === "string" ? raw.userId : "";
  if (!staff.has(userId)) return "Выберите сотрудника из списка.";
  if (raw.action !== "add" && raw.action !== "remove") return "Выберите: добавить или убрать.";
  const reason = text(raw.reason);
  if (!reason) return "Напишите причину.";
  if (reason.length > RATING_LIMITS.reason) return `Причина не длиннее ${RATING_LIMITS.reason} знаков.`;
  return { userId, action: raw.action, reason };
}

/** Полных недель от since до at; без даты — null. */
export const serviceWeeks = (since: Date | null, at: Date): number | null =>
  since ? Math.max(0, Math.floor((at.getTime() - since.getTime()) / WEEK_MS)) : null;

/** Дата начала отсчёта, чтобы на момент at было ровно weeks полных недель (дальше +1 сама). */
export const sinceForWeeks = (weeks: number, at: Date): Date => new Date(at.getTime() - weeks * WEEK_MS);

/** Число недель из формы: целое 0…2000. */
export function checkServiceWeeks(raw: unknown): number | string {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= RATING_LIMITS.weeks
    ? n
    : `Недель — целое число от 0 до ${RATING_LIMITS.weeks}.`;
}

/** Строка экспорта: «Имя Фамилия;Статик;Ранг;Недели». «;» и переводы строк в значениях заменяются. */
export function premiumLine(p: {
  name: string;
  staticId: string | null;
  rank: number | null;
  weeks: number | null;
}): string {
  const clean = (v: string) => v.replace(/[;\r\n]+/g, " ").trim();
  return [clean(p.name), clean(p.staticId ?? ""), p.rank ?? "", p.weeks ?? ""].join(";");
}

// ---------------- Доска почёта ----------------

export interface HonorDraft {
  department: EmsDepartment;
  userId: string;
  description: string;
  /** Ключ фото в бакете (forms/…); null — без фото (показывается аватар Discord). */
  photo: string | null;
}

/** Выбор на доску почёта: отдел, сотрудник из рейтинга недели этого отдела, описание, фото. */
export function checkHonor(
  raw: unknown,
  candidates: (department: EmsDepartment) => ReadonlySet<string>,
  mediaKey: RegExp,
): HonorDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (!isEmsDepartment(raw.department)) return "Выберите отдел.";
  const department = raw.department;
  const userId = typeof raw.userId === "string" ? raw.userId : "";
  if (!candidates(department).has(userId)) return "Выберите сотрудника из рейтинга недели этого отдела.";
  const description = text(raw.description);
  if (!description) return "Напишите короткое описание: за что.";
  if (description.length > RATING_LIMITS.honorDescription)
    return `Описание не длиннее ${RATING_LIMITS.honorDescription} знаков.`;
  let photo: string | null = null;
  if (raw.photo !== undefined && raw.photo !== null && raw.photo !== "") {
    if (typeof raw.photo !== "string" || !mediaKey.test(raw.photo) || /\.(mp4|webm|mov)$/.test(raw.photo))
      return "Фото не подходит: загрузите его заново.";
    photo = raw.photo;
  }
  return { department, userId, description, photo };
}

/** Выбор недели можно менять до конца следующей недели. */
export const honorEditable = (weekEnd: Date, now = new Date()) => now.getTime() < weekEnd.getTime() + WEEK_MS;
