/**
 * Брифинги (№119, решено 2026-12-09).
 *
 * - Кто и для каких отделов проводит: руководство и старший состав HAD — для всех; старший состав отдела
 *   (не HAD) — для своего отдела, старший состав DI — ещё и для IN, сотрудники DI — для IN; средний состав
 *   HAD — для одного любого отдела, для нескольких — после согласования на сайте старшим составом HAD или
 *   руководством. Остальной средний состав брифинги не проводит.
 * - Объявляют не раньше чем за 40 и не позднее чем за 15 минут до начала; указывают только время, отделы,
 *   место и нужен ли отчёт. После согласования (или сразу) в канал брифингов уходит объявление с ролями отделов.
 * - Во время брифинга проводящий прикладывает скриншоты планшета (кто в онлайне) и строя и вписывает Static ID
 *   тех, кто на брифинге, и тех, кто в онлайне. Брифинг идёт не дольше 40 минут — дольше, руководству приходит
 *   уведомление (бот EMS).
 * - Завершают проводящий, старший состав HAD или руководство. Кто был в онлайне, но не пришёл, получает проект
 *   «Строгий выговор» по статье из настроек (13.8) от имени проводящего; одобряет любой старший состав HAD или
 *   руководство, даже если он сам проводил брифинг.
 * - С отчётом: с тех, кто был на брифинге, — отчёт за период не длиннее часа; сдать — за 30 минут после
 *   окончания, позже не принимается, а проводящему приходит уведомление, что за это нужно выговор. В отчёте —
 *   ПМП или больничная работа (справки, таблетки, вакцины).
 */
import { parseMskLocal } from "./absences";
import {
  EMS_DEPARTMENTS,
  type EmsActor,
  type EmsDepartment,
  isEmsDepartment,
  isLeadership,
  isSeniorOf,
} from "./ems-roles";
import type { OutboxMessage } from "./notifications";
import { splitStaticIds } from "./work";

export const BRIEFING_LIMITS = {
  /** Объявить — не раньше чем за 40 и не позднее чем за 15 минут до начала. */
  announceMinMinutes: 15,
  announceMaxMinutes: 40,
  /** Дольше — уведомление руководству. */
  maxMinutes: 40,
  /** Отчёт после брифинга сдают за 30 минут после конца периода. */
  reportMinutes: 30,
  /** Период отчёта — с завершения брифинга, не длиннее часа (№128). */
  periodMaxMinutes: 60,
  location: 200,
  note: 500,
  statics: 300,
  article: 16,
  comment: 1000,
  photos: 30,
} as const;

/** Запас на время, пока человек заполнял форму. */
const SLACK_MS = 60_000;

// ---------------- Настройки ----------------

/** Настройки брифингов (ems_norms): канал объявлений, статья за неявку, место по умолчанию. */
export interface BriefingRules {
  channelId: string | null;
  /** Статья устава в проекте взыскания за неявку. */
  article: string;
  /** Место в объявлении по умолчанию. */
  location: string;
}

export const BRIEFING_RULES_SCOPE = "BRIEF";
export const DEFAULT_BRIEFING_RULES: BriefingRules = {
  channelId: null,
  article: "13.8",
  location: "на задней парковке ELSH",
};

const DISCORD_ID = /^\d{17,20}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

export function checkBriefingRules(raw: unknown): BriefingRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const channelId = typeof raw.channelId === "string" && raw.channelId ? raw.channelId : null;
  if (channelId !== null && !DISCORD_ID.test(channelId)) return "Выберите канал из списка.";
  const article = text(raw.article);
  if (!/^\d+(\.\d+)*$/.test(article) || article.length > BRIEFING_LIMITS.article)
    return "Статья — номер вида 13.8.";
  const location = text(raw.location);
  if (!location) return "Укажите место брифинга по умолчанию.";
  if (location.length > BRIEFING_LIMITS.location)
    return `Место — не длиннее ${BRIEFING_LIMITS.location} знаков.`;
  return { channelId, article, location };
}

export function parseBriefingRules(json: string | null | undefined): BriefingRules {
  if (!json) return { ...DEFAULT_BRIEFING_RULES };
  try {
    const r = checkBriefingRules(JSON.parse(json));
    return typeof r === "string" ? { ...DEFAULT_BRIEFING_RULES } : r;
  } catch {
    return { ...DEFAULT_BRIEFING_RULES };
  }
}

// ---------------- Права ----------------

const inHad = (a: EmsActor) => a.departments.has("HAD");
const seniorHad = (a: EmsActor) => isSeniorOf(a, "HAD");

/** Руководство и старший состав HAD (техадминистратор — тоже): согласуют, завершают любой, одобряют неявку. */
export const briefingSupervisor = (a: EmsActor): boolean => a.admin || isLeadership(a) || seniorHad(a);

export interface BriefingScope {
  /** Для каких отделов человек может провести брифинг. Пусто — не проводит. */
  departments: EmsDepartment[];
  /** Средний состав HAD: для нескольких отделов сразу — только после согласования. */
  approvalForMany: boolean;
}

/** Для кого человек проводит брифинги (№119). */
export function briefingScope(a: EmsActor | null): BriefingScope {
  if (!a || a.offServer) return { departments: [], approvalForMany: false };
  if (briefingSupervisor(a)) return { departments: [...EMS_DEPARTMENTS], approvalForMany: false };
  if (inHad(a)) return { departments: [...EMS_DEPARTMENTS], approvalForMany: true };
  const own = new Set<EmsDepartment>();
  for (const d of EMS_DEPARTMENTS) if (d !== "HAD" && isSeniorOf(a, d)) own.add(d);
  if (own.has("DI") || a.departments.has("DI")) own.add("IN");
  return { departments: EMS_DEPARTMENTS.filter((d) => own.has(d)), approvalForMany: false };
}

// ---------------- Состояние ----------------

/** Хранимый статус: approval — ждёт согласования, scheduled — объявлен, ended, rejected, cancelled. */
export const BRIEFING_STATUSES = ["approval", "scheduled", "ended", "rejected", "cancelled"] as const;
export type BriefingStatus = (typeof BRIEFING_STATUSES)[number];

/** Что видит человек: к хранимому — «идёт» после начала и «не согласован вовремя». */
export type BriefingPhase =
  "approval" | "expired" | "scheduled" | "running" | "ended" | "rejected" | "cancelled";
export const BRIEFING_PHASE_TITLE: Record<BriefingPhase, string> = {
  approval: "Ждёт согласования",
  expired: "Не согласован вовремя",
  scheduled: "Объявлен",
  running: "Идёт",
  ended: "Завершён",
  rejected: "Не согласован",
  cancelled: "Отменён",
};

export function briefingPhase(b: { status: string; startsAt: Date }, now = new Date()): BriefingPhase {
  if (b.status === "approval") return now.getTime() >= b.startsAt.getTime() ? "expired" : "approval";
  if (b.status === "scheduled") return now.getTime() >= b.startsAt.getTime() ? "running" : "scheduled";
  return (BRIEFING_STATUSES as readonly string[]).includes(b.status)
    ? (b.status as BriefingPhase)
    : "cancelled";
}

/** Идёт дольше 40 минут. */
export const isBriefingOverrun = (b: { startsAt: Date }, now = new Date()): boolean =>
  now.getTime() - b.startsAt.getTime() > BRIEFING_LIMITS.maxMinutes * 60_000;

export const parseDepartments = (v: string): EmsDepartment[] =>
  EMS_DEPARTMENTS.filter((d) => v.split(",").includes(d));

// ---------------- Проверка ввода ----------------

export interface BriefingDraft {
  departments: EmsDepartment[];
  startsAt: Date;
  withReport: boolean;
  location: string;
  note: string;
  /** Нужно согласование: средний состав HAD — для нескольких отделов. */
  needsApproval: boolean;
}

/** Новый брифинг: отделы из доступных, начало через 15–40 минут, место, с отчётом или без. */
export function checkBriefingDraft(
  raw: unknown,
  scope: BriefingScope,
  rules: BriefingRules,
  now = new Date(),
): BriefingDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  if (!scope.departments.length) return "Вам нельзя проводить брифинги.";
  const list = Array.isArray(raw.departments) ? raw.departments : [];
  const departments = EMS_DEPARTMENTS.filter((d) => list.includes(d));
  if (!departments.length) return "Выберите отделы.";
  if (list.some((d) => !isEmsDepartment(d))) return "Выберите отделы из списка.";
  const outside = departments.filter((d) => !scope.departments.includes(d));
  if (outside.length) return `Для ${outside.join(", ")} вам брифинг не провести.`;
  const startsAt = parseMskLocal(raw.startsAt);
  if (!startsAt) return "Укажите время начала по МСК.";
  const ahead = startsAt.getTime() - now.getTime();
  if (ahead < BRIEFING_LIMITS.announceMinMinutes * 60_000 - SLACK_MS)
    return `Объявить брифинг можно не позднее чем за ${BRIEFING_LIMITS.announceMinMinutes} минут до начала.`;
  if (ahead > BRIEFING_LIMITS.announceMaxMinutes * 60_000 + SLACK_MS)
    return `Объявить брифинг можно не раньше чем за ${BRIEFING_LIMITS.announceMaxMinutes} минут до начала.`;
  const location = text(raw.location) || rules.location;
  if (location.length > BRIEFING_LIMITS.location)
    return `Место — не длиннее ${BRIEFING_LIMITS.location} знаков.`;
  const note = text(raw.note);
  if (note.length > BRIEFING_LIMITS.note) return `Комментарий — не длиннее ${BRIEFING_LIMITS.note} знаков.`;
  return {
    departments,
    startsAt,
    withReport: raw.withReport === true,
    location,
    note,
    needsApproval: scope.approvalForMany && departments.length > 1,
  };
}

export interface BriefingFinish {
  present: string[];
  online: string[];
  /** Были в онлайне, но не на брифинге. */
  absent: string[];
  /** С отчётом: период работы — с завершения брифинга, не длиннее часа. */
  period: { from: Date; to: Date } | null;
}

/**
 * Завершение: Static ID на брифинге и в онлайне; с отчётом — сколько минут работать после брифинга (до 60).
 * Период начинается с завершения брифинга (№128).
 */
export function checkBriefingFinish(
  raw: unknown,
  b: { withReport: boolean; startsAt: Date },
  now = new Date(),
): BriefingFinish | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const present = splitStaticIds(text(raw.present));
  const online = splitStaticIds(text(raw.online));
  if (!present.length) return "Впишите Static ID тех, кто на брифинге.";
  if (present.length > BRIEFING_LIMITS.statics || online.length > BRIEFING_LIMITS.statics)
    return `Не больше ${BRIEFING_LIMITS.statics} Static ID в поле.`;
  const absent = online.filter((s) => !present.includes(s));
  if (!b.withReport) return { present, online, absent, period: null };
  const minutes = Number(typeof raw.minutes === "string" ? raw.minutes.trim() : raw.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > BRIEFING_LIMITS.periodMaxMinutes)
    return `Укажите время работы после брифинга: от 1 до ${BRIEFING_LIMITS.periodMaxMinutes} минут.`;
  const from = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  return { present, online, absent, period: { from, to: new Date(from.getTime() + minutes * 60_000) } };
}

/** Срок отчёта после брифинга: 30 минут с конца периода. */
export const briefingReportDue = (periodTo: Date): Date =>
  new Date(periodTo.getTime() + BRIEFING_LIMITS.reportMinutes * 60_000);

// ---------------- Объявление ----------------

const mskTime = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

/** Брифинг для всех отделов EMS. */
export const isAllDepartments = (departments: readonly EmsDepartment[]): boolean =>
  EMS_DEPARTMENTS.every((d) => departments.includes(d));

/**
 * Объявление в канал брифингов: время, роли отделов (или их названия, если ролей нет), место. Для всех
 * отделов — одна роль фракции (роль «Сотрудник EMS», №124), если она есть.
 */
export function briefingAnnouncement(input: {
  startsAt: Date;
  departments: readonly EmsDepartment[];
  /** Роль Discord отдела; нет роли — название отдела. */
  roles: Partial<Record<EmsDepartment, string>>;
  /** Роль фракции (сотрудники EMS) — для брифинга всем отделам. */
  factionRole?: string | null;
  location: string;
  organizerId: string;
}): OutboxMessage {
  const all = isAllDepartments(input.departments) && !!input.factionRole;
  const tags = all
    ? [`<@&${input.factionRole}>`]
    : input.departments.map((d) => (input.roles[d] ? `<@&${input.roles[d]}>` : d));
  const mentionRoles = all
    ? [input.factionRole!]
    : input.departments.flatMap((d) => (input.roles[d] ? [input.roles[d]!] : []));
  return {
    content: [
      `Уважаемые коллеги! В ${mskTime.format(input.startsAt)} пройдет брифинг для ${tags.join(", ")} ${input.location}.`,
      "Явка на брифинг - обязательна! Неявка на брифинг - наказуема и приведет к взысканию. У кого есть вопросы, " +
        `отписывайте в спецсвязь проводящему брифинг (<@${input.organizerId}>). Так же напоминаю, что после ` +
        "объявления в рацию о брифинге вы не имеете право брать отпуска, перерывы, уходить в комнату отдыха и " +
        "покидать город!",
    ].join("\n"),
    mentionRoles,
  };
}

/** Отмена объявленного брифинга — в тот же канал. */
export function briefingCancelNotice(input: {
  startsAt: Date;
  departments: readonly EmsDepartment[];
}): OutboxMessage {
  return {
    content: `Брифинг в ${mskTime.format(input.startsAt)} для ${
      isAllDepartments(input.departments) ? "всех отделов" : input.departments.join(", ")
    } отменён.`,
  };
}

// ---------------- Отчёт после брифинга ----------------

/** В отчёте после брифинга — ПМП или больничная работа (№119). */
export const WORK_TYPES = ["fa", "hospital"] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export const WORK_TYPE_TITLE: Record<WorkType, string> = { fa: "ПМП", hospital: "Больничная работа" };
export const HOSPITAL_WORK = ["certs", "pills", "vaccines"] as const;
export type HospitalWork = (typeof HOSPITAL_WORK)[number];
export const HOSPITAL_WORK_TITLE: Record<HospitalWork, string> = {
  certs: "Справки",
  pills: "Таблетки",
  vaccines: "Вакцины",
};

/** Вид работы в отчёте после брифинга: «fa» или «hospital:certs,pills». */
export function checkWorkType(raw: unknown): string | { error: string } {
  const v = isObj(raw) ? raw : {};
  if (v.type === "fa") return "fa";
  if (v.type !== "hospital") return { error: "Выберите: ПМП или больничная работа." };
  const items = Array.isArray(v.items) ? HOSPITAL_WORK.filter((h) => (v.items as unknown[]).includes(h)) : [];
  if (!items.length) return { error: "Отметьте, что делали: справки, таблетки или вакцины." };
  return `hospital:${items.join(",")}`;
}

/** «Больничная работа: справки, вакцины» — для показа. */
export function workTypeText(v: string | null): string | null {
  if (!v) return null;
  if (v === "fa") return WORK_TYPE_TITLE.fa;
  const [kind, list] = v.split(":");
  if (kind !== "hospital") return null;
  const items = (list ?? "")
    .split(",")
    .filter((x): x is HospitalWork => (HOSPITAL_WORK as readonly string[]).includes(x))
    .map((x) => HOSPITAL_WORK_TITLE[x].toLowerCase());
  return items.length ? `${WORK_TYPE_TITLE.hospital}: ${items.join(", ")}` : WORK_TYPE_TITLE.hospital;
}
