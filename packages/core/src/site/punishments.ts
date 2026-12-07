/**
 * Взыскания (Г5а, §10.2, §7.4; решено 2026-12-04, этап 9).
 *
 * Строго разделены: заявка на взыскание (проект, «На одобрении»), действующее взыскание, отработка,
 * обжалование и отмена. Виды — строгий выговор, переаттестация, увольнение (устных и предупреждений нет).
 * Ступени считаются только по действующим строгим выговорам: на пределе (обычно 3/3, IN и старший состав
 * 2/2) — увольнение или снятие с должности вместо отработки. Срок отработки — 48 ч, у старшего состава 72 ч;
 * просроченное помечается, следующий выговор выдаёт человек (статьи для автовыдачи нет). Роли Discord сайт
 * не трогает: запись и ЛС сотруднику.
 */
import { type EmsActor, type EmsDepartment, isEmsDepartment, isLeadership } from "./ems-roles";
import type { FormMediaAnswer } from "./forms";
import { EMS_RANK } from "./ranks";

/**
 * strict2 — два строгих выговора сразу (решено 2026-12-08): вид только у проекта. Вступая в силу, он
 * становится двумя записями strict: каждая отрабатывается отдельно.
 */
export const PUNISHMENT_KINDS = ["strict", "strict2", "recert", "dismissal"] as const;
export type PunishmentKind = (typeof PUNISHMENT_KINDS)[number];
export const PUNISHMENT_KIND_TITLE: Record<PunishmentKind, string> = {
  strict: "Строгий выговор",
  strict2: "Строгий выговор 2/3",
  recert: "Переаттестация",
  dismissal: "Увольнение",
};
export const isPunishmentKind = (v: unknown): v is PunishmentKind =>
  typeof v === "string" && (PUNISHMENT_KINDS as readonly string[]).includes(v);

export const PUNISHMENT_STATUSES = [
  "pending",
  "rejected",
  "withdrawn",
  "active",
  "worked_off",
  "annulled",
] as const;
export type PunishmentStatus = (typeof PUNISHMENT_STATUSES)[number];
export const PUNISHMENT_STATUS_TITLE: Record<PunishmentStatus, string> = {
  pending: "На одобрении",
  rejected: "Проект отклонён",
  withdrawn: "Отозван",
  active: "Действует",
  worked_off: "Отработано",
  annulled: "Аннулировано",
};
export const isPunishmentStatus = (v: unknown): v is PunishmentStatus =>
  typeof v === "string" && (PUNISHMENT_STATUSES as readonly string[]).includes(v);

/** Архив — то, что уже не действует и не ждёт решения. */
export const PUNISHMENT_ARCHIVE: readonly PunishmentStatus[] = ["withdrawn", "worked_off", "annulled"];

/** Ранговая категория: от неё предел и срок отработки. */
export const PUNISHMENT_TRACKS = ["ordinary", "intern", "senior"] as const;
export type PunishmentTrack = (typeof PUNISHMENT_TRACKS)[number];
export const PUNISHMENT_TRACK_TITLE: Record<PunishmentTrack, string> = {
  ordinary: "Обычный состав",
  intern: "IN",
  senior: "Старший состав",
};
export const isPunishmentTrack = (v: unknown): v is PunishmentTrack =>
  typeof v === "string" && (PUNISHMENT_TRACKS as readonly string[]).includes(v);

/** Старший состав — HighStaff, руководство, ранги 10+; IN — только IN; остальные — обычный. */
export function punishmentTrack(actor: EmsActor | null, rank: number | null): PunishmentTrack {
  if (actor && (actor.highStaff || isLeadership(actor))) return "senior";
  if (rank !== null && rank > EMS_RANK.ordinaryMax) return "senior";
  if (actor && actor.departments.size > 0 && [...actor.departments].every((d) => d === "IN")) return "intern";
  return "ordinary";
}

/**
 * Старший состав для прав на выдачу (решено 2026-12-08): как у категории, но инструктор без HighStaff —
 * не старший состав, даже если его ранг 10+.
 */
export function isSeniorSubject(actor: EmsActor, rank: number | null): boolean {
  if (actor.highStaff || isLeadership(actor)) return true;
  const instructor = [...actor.positions.values()].some((s) => s.has("instructor"));
  return !instructor && punishmentTrack(actor, rank) === "senior";
}

// ---------------- Настройки (Ж4) ----------------

export interface PunishmentRules {
  /** Предел строгих выговоров: на нём — итоговая мера вместо отработки. */
  limits: Record<PunishmentTrack, number>;
  /** Итоговая мера на пределе. */
  finalMeasure: Record<PunishmentTrack, string>;
  /** Срок отработки, часов. */
  hours: Record<PunishmentTrack, number>;
  /** Что отработать на ступени: [0] — 1-я ступень, [1] — 2-я… Пусто — не задано. */
  workoff: string[];
  note: string;
}

export const PUNISHMENT_LIMITS = {
  limit: 10,
  hours: 24 * 30,
  measure: 100,
  workoff: 500,
  note: 1000,
} as const;

export const DEFAULT_PUNISHMENT_RULES: PunishmentRules = {
  limits: { ordinary: 3, intern: 2, senior: 2 },
  finalMeasure: { ordinary: "Увольнение", intern: "Увольнение", senior: "Снятие с должности" },
  hours: { ordinary: 48, intern: 48, senior: 72 },
  workoff: [],
  note: "",
};

/** Набор настроек хранится как нормативы (`ems_norms`) под этим ключом. */
export const PUNISHMENT_RULES_SCOPE = "DISC";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

/** Настройки из редактора. Строка — текст ошибки. */
export function checkPunishmentRules(raw: unknown): PunishmentRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const out: PunishmentRules = structuredClone(DEFAULT_PUNISHMENT_RULES);
  for (const t of PUNISHMENT_TRACKS) {
    const title = PUNISHMENT_TRACK_TITLE[t];
    const limit = Number(isObj(raw.limits) ? raw.limits[t] : NaN);
    if (!Number.isInteger(limit) || limit < 1 || limit > PUNISHMENT_LIMITS.limit)
      return `${title}: предел — целое от 1 до ${PUNISHMENT_LIMITS.limit}.`;
    const hours = Number(isObj(raw.hours) ? raw.hours[t] : NaN);
    if (!Number.isInteger(hours) || hours < 1 || hours > PUNISHMENT_LIMITS.hours)
      return `${title}: срок отработки — целое число часов от 1 до ${PUNISHMENT_LIMITS.hours}.`;
    const measure = str(isObj(raw.finalMeasure) ? raw.finalMeasure[t] : "");
    if (!measure) return `${title}: напишите меру на пределе.`;
    if (measure.length > PUNISHMENT_LIMITS.measure)
      return `${title}: мера не длиннее ${PUNISHMENT_LIMITS.measure} знаков.`;
    out.limits[t] = limit;
    out.hours[t] = hours;
    out.finalMeasure[t] = measure;
  }
  const workoff = Array.isArray(raw.workoff) ? raw.workoff.map(str) : [];
  if (workoff.some((w) => w.length > PUNISHMENT_LIMITS.workoff))
    return `Отработка на ступени — не длиннее ${PUNISHMENT_LIMITS.workoff} знаков.`;
  const top = Math.max(...PUNISHMENT_TRACKS.map((t) => out.limits[t]));
  out.workoff = workoff.slice(0, top - 1);
  while (out.workoff.length && !out.workoff[out.workoff.length - 1]) out.workoff.pop();
  out.note = str(raw.note);
  if (out.note.length > PUNISHMENT_LIMITS.note)
    return `Пояснение не длиннее ${PUNISHMENT_LIMITS.note} знаков.`;
  return out;
}

export function parsePunishmentRules(json: string | null | undefined): PunishmentRules {
  if (!json) return structuredClone(DEFAULT_PUNISHMENT_RULES);
  try {
    const r = checkPunishmentRules(JSON.parse(json));
    return typeof r === "string" ? structuredClone(DEFAULT_PUNISHMENT_RULES) : r;
  } catch {
    return structuredClone(DEFAULT_PUNISHMENT_RULES);
  }
}

// ---------------- Ступень и срок ----------------

export interface PunishmentStep {
  /** Ступень этого выговора: 1 из 3… */
  step: number;
  limit: number;
  /** Предел достигнут: итоговая мера вместо отработки, срока нет. */
  final: boolean;
  /** До какого момента отработать; null — не нужно. */
  dueAt: Date | null;
}

/**
 * Ступень при вступлении в силу. activeStrict — сколько у человека уже действующих строгих выговоров.
 * Не строгий выговор — без ступени и срока (null).
 */
export function punishmentStep(
  kind: PunishmentKind,
  track: PunishmentTrack,
  activeStrict: number,
  rules: PunishmentRules,
  at: Date,
): PunishmentStep | null {
  if (kind !== "strict") return null;
  const limit = rules.limits[track];
  const step = activeStrict + 1;
  const final = step >= limit;
  return {
    step,
    limit,
    final,
    dueAt: final ? null : new Date(at.getTime() + rules.hours[track] * 3_600_000),
  };
}

/**
 * Ступени всех записей, которые создаст вид: у strict2 — две подряд; если предел уже на первой, второй
 * нет. Не строгий выговор — пусто.
 */
export function punishmentSteps(
  kind: PunishmentKind,
  track: PunishmentTrack,
  activeStrict: number,
  rules: PunishmentRules,
  at: Date,
): PunishmentStep[] {
  if (kind !== "strict" && kind !== "strict2") return [];
  const first = punishmentStep("strict", track, activeStrict, rules, at)!;
  if (kind === "strict" || first.final) return [first];
  return [first, punishmentStep("strict", track, activeStrict + 1, rules, at)!];
}

/** Что отработать на ступени (текст настройки) или null. */
export const workoffNote = (rules: PunishmentRules, step: number | null): string | null =>
  step ? rules.workoff[step - 1] || null : null;

export const isPunishmentOverdue = (p: { status: string; dueAt: Date | null }, now = new Date()): boolean =>
  p.status === "active" && p.dueAt !== null && p.dueAt.getTime() <= now.getTime();

// ---------------- Проект взыскания ----------------

export const PUNISHMENT_TEXT = {
  name: 100,
  staticId: 16,
  reason: 2000,
  comment: 1000,
  request: 2000,
} as const;
export const PUNISHMENT_EVIDENCE = { files: 20, links: 10 } as const;

export interface PunishmentDraft {
  /** Discord ID сотрудника из списка: ручного ввода нет (решено 2026-12-08). */
  subjectId: string;
  /** Отдел взыскания; "" — без отдела. */
  department: EmsDepartment | "";
  kind: PunishmentKind;
  articleId: number | null;
  reason: string;
  evidence: FormMediaAnswer;
}

/** Доказательства: файлы бакета и ссылки https. Строка — ошибка. */
export function checkEvidence(raw: unknown, mediaKey: RegExp): FormMediaAnswer | string {
  const v = isObj(raw) ? raw : {};
  const files = Array.isArray(v.files) ? [...new Set(v.files.filter((x) => typeof x === "string"))] : [];
  const links = Array.isArray(v.links) ? [...new Set(v.links.map(str).filter(Boolean))] : [];
  if (files.length > PUNISHMENT_EVIDENCE.files) return `Не больше ${PUNISHMENT_EVIDENCE.files} файлов.`;
  if (links.length > PUNISHMENT_EVIDENCE.links) return `Не больше ${PUNISHMENT_EVIDENCE.links} ссылок.`;
  if (files.some((f) => !mediaKey.test(f))) return "Файл не найден: загрузите его заново.";
  if (links.some((l) => !/^https:\/\/\S{3,490}$/i.test(l))) return "Ссылка — адрес вида https://…";
  return { files, links };
}

/** Проект из формы. Строка — ошибка; сотрудник — только из списка, по ID. */
export function checkPunishmentDraft(raw: unknown, mediaKey: RegExp): PunishmentDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const subjectId =
    typeof raw.subjectId === "string" && /^\d{5,20}$/.test(raw.subjectId) ? raw.subjectId : null;
  if (!subjectId) return "Выберите сотрудника из списка.";
  const department = raw.department === "" ? "" : isEmsDepartment(raw.department) ? raw.department : null;
  if (department === null) return "Выберите отдел взыскания.";
  if (!isPunishmentKind(raw.kind)) return "Выберите вид взыскания.";
  const articleId =
    Number.isInteger(raw.articleId) && Number(raw.articleId) > 0 ? Number(raw.articleId) : null;
  const reason = str(raw.reason);
  if (!reason) return "Напишите причину.";
  if (reason.length > PUNISHMENT_TEXT.reason) return `Причина не длиннее ${PUNISHMENT_TEXT.reason} знаков.`;
  const evidence = checkEvidence(raw.evidence, mediaKey);
  if (typeof evidence === "string") return evidence;
  return { subjectId, department, kind: raw.kind, articleId, reason, evidence };
}

// ---------------- Отработка и обжалование ----------------

export const PUNISHMENT_REQUEST_KINDS = ["workoff", "appeal"] as const;
export type PunishmentRequestKind = (typeof PUNISHMENT_REQUEST_KINDS)[number];
export const PUNISHMENT_REQUEST_TITLE: Record<PunishmentRequestKind, string> = {
  workoff: "Отработка",
  appeal: "Обжалование",
};
export const isPunishmentRequestKind = (v: unknown): v is PunishmentRequestKind =>
  v === "workoff" || v === "appeal";

export const PUNISHMENT_REQUEST_STATUS_TITLE: Record<string, string> = {
  pending: "На рассмотрении",
  approved: "Принято",
  rejected: "Отклонено",
  withdrawn: "Отозвано",
};

/**
 * Можно ли подать: только на действующее взыскание; отработка — только строгого выговора не на пределе
 * (на пределе — итоговая мера); обжаловать можно любое действующее.
 */
export function canRequest(
  p: { status: string; kind: string; final: boolean },
  kind: PunishmentRequestKind,
): string | null {
  if (p.status !== "active") return "Взыскание уже не действует.";
  if (kind === "workoff" && p.kind !== "strict") return "Отрабатывается только строгий выговор.";
  if (kind === "workoff" && p.final) return "На пределе выговоров отработки нет.";
  return null;
}

// ---------------- История ----------------

export const PUNISHMENT_ACTION_TITLE: Record<string, string> = {
  create: "Проект создан",
  issue: "Выдано сразу",
  approve: "Одобрено",
  reject: "Проект отклонён",
  resubmit: "Исправлено и отправлено снова",
  withdraw: "Проект отозван",
  workoff_request: "Подана отработка",
  workoff_approve: "Отработка принята",
  workoff_reject: "Отработка отклонена",
  appeal_request: "Подано обжалование",
  appeal_approve: "Обжалование принято — аннулировано",
  appeal_reject: "Обжалование отклонено",
  cancel: "Отменено",
  overdue: "Просрочена отработка",
};

/** Подпись ступени: «1/3», на пределе — «3/3 · Увольнение». */
export function stepLabel(
  p: { step: number | null; stepLimit: number | null; final: boolean; track: string },
  rules: PunishmentRules,
): string | null {
  if (!p.step || !p.stepLimit) return null;
  const measure = isPunishmentTrack(p.track) ? rules.finalMeasure[p.track] : "";
  return `${p.step}/${p.stepLimit}${p.final && measure ? ` · ${measure}` : ""}`;
}
