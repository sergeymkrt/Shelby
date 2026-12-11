/**
 * Проверка на прогулы | HAD (ТЗ 2026-12-11).
 *
 * - Сотрудник HAD бронирует маршрут: номер из справочника, начало — за 1 минуту … 2 часа, длится 30 минут.
 * - КД от начала проверки: свои проверки — не чаще раза в 30 минут, маршрут разными сотрудниками — раз в
 *   60 минут, тот же маршрут тем же сотрудником — раз в 120 минут. Учитываются и будущие брони. Отмена до
 *   начала КД не оставляет, после начала — оставляет; досрочный отчёт КД не сокращает.
 * - Одновременно — не больше двух броней: ждущая и идущая проверка занимают слот, просроченная (30 минут
 *   прошло) и проверка с отчётом — нет.
 * - Отчёт: доказательства (файлы или ссылки) и Static прогульщиков. Конец проверки — время отчёта, но не
 *   позже 30 минут от начала. Сверка прогульщиков — за время самой проверки.
 * - Рассматривают: Dep Head и Head HAD — отчёты обычных сотрудников (не свои); куратор HAD — все, кроме
 *   руководства, и свои; руководство — всё. Одобрение — проекты «Строгий выговор» прошедшим сверку.
 */
import type { FormMediaAnswer } from "./forms";
import type { OutboxMessage } from "./notifications";

const MIN = 60_000;

export const TRUANCY_LIMITS = {
  /** Длительность проверки, минут. */
  duration: 30,
  /** Бронь — не раньше чем за … минут до начала. */
  maxAhead: 120,
  /** … и не позднее чем за … минут. */
  minAhead: 1,
  /** Свои проверки — не чаще. */
  selfCd: 30,
  /** Маршрут разными сотрудниками — не чаще. */
  routeCd: 60,
  /** Тот же маршрут тем же сотрудником — не чаще. */
  sameRouteCd: 120,
  /** Одновременных броней. */
  bookings: 2,
  /** Напоминание об отчёте — через столько минут от начала. */
  remindAfter: 60,
  routes: 100,
  routeNumber: 9999,
  points: 40,
  point: 120,
  statics: 30,
  comment: 1000,
  reason: 1000,
  photos: 50,
  videos: 10,
  links: 20,
  note: 1000,
  article: 16,
} as const;

// ---------------- Статусы ----------------

/** Хранимый статус проверки. Ждёт / идёт / просрочено — это booked, а фазу даёт время. */
export const TRUANCY_STATUSES = ["booked", "review", "approved", "rejected", "cancelled"] as const;
export type TruancyStatus = (typeof TRUANCY_STATUSES)[number];

export const TRUANCY_PHASES = [
  "waiting",
  "active",
  "overdue",
  "review",
  "approved",
  "rejected",
  "cancelled",
] as const;
export type TruancyPhase = (typeof TRUANCY_PHASES)[number];

export const TRUANCY_PHASE_TITLE: Record<TruancyPhase, string> = {
  waiting: "Ожидает начала",
  active: "Проверяется",
  overdue: "Просрочено",
  review: "Ожидает рассмотрения",
  approved: "Одобрено",
  rejected: "Отклонено",
  cancelled: "Отменено",
};

export const isTruancyStatus = (v: unknown): v is TruancyStatus =>
  typeof v === "string" && (TRUANCY_STATUSES as readonly string[]).includes(v);

/** Плановый конец: начало + 30 минут. */
export const truancyPlannedEnd = (startsAt: Date): Date =>
  new Date(startsAt.getTime() + TRUANCY_LIMITS.duration * MIN);

/** Фаза для показа: у брони — по времени. */
export function truancyPhase(c: { status: string; startsAt: Date }, now = new Date()): TruancyPhase {
  if (c.status !== "booked") return isTruancyStatus(c.status) ? (c.status as TruancyPhase) : "cancelled";
  if (now.getTime() < c.startsAt.getTime()) return "waiting";
  return now.getTime() < truancyPlannedEnd(c.startsAt).getTime() ? "active" : "overdue";
}

/** Фактический конец проверки при отчёте в момент at: не позже плановых 30 минут. */
export const truancyFinish = (startsAt: Date, at: Date): Date =>
  new Date(Math.min(at.getTime(), truancyPlannedEnd(startsAt).getTime()));

// ---------------- Бронирование ----------------

export interface TruancyBookedCheck {
  id?: number;
  authorId: string;
  routeId: number;
  startsAt: Date;
  status: string;
  cancelledAt: Date | null;
}

/** Даёт ли проверка КД: отменённая до начала — нет. */
export const truancyCountsForCd = (c: TruancyBookedCheck): boolean =>
  c.status !== "cancelled" || (!!c.cancelledAt && c.cancelledAt.getTime() >= c.startsAt.getTime());

/** Занимает ли проверка слот брони: ждёт или идёт, отчёта ещё нет. */
export const truancyHoldsSlot = (c: TruancyBookedCheck, now: Date): boolean =>
  c.status === "booked" && now.getTime() < truancyPlannedEnd(c.startsAt).getTime();

const hhmm = (d: Date) => {
  const m = new Date(d.getTime() + 3 * 3_600_000);
  return `${String(m.getUTCHours()).padStart(2, "0")}:${String(m.getUTCMinutes()).padStart(2, "0")}`;
};

/** «15:00» по Москве. */
export const formatTruancyTime = (d: Date): string => hhmm(d);

/** «15:00–15:30» по Москве. */
export const truancyTimeRange = (from: Date, to: Date): string => `${hhmm(from)}–${hhmm(to)}`;

/** Почему в момент t нельзя начать проверку из-за КД; null — можно. */
function cdConflict(
  want: { authorId: string; routeId: number },
  t: number,
  existing: readonly TruancyBookedCheck[],
): string | null {
  for (const c of existing) {
    if (!truancyCountsForCd(c)) continue;
    const gap = Math.abs(t - c.startsAt.getTime()) / MIN;
    const mine = c.authorId === want.authorId;
    const sameRoute = c.routeId === want.routeId;
    if (mine && sameRoute && gap < TRUANCY_LIMITS.sameRouteCd)
      return `Этот маршрут вы проверяете не чаще раза в ${TRUANCY_LIMITS.sameRouteCd} минут (ваша проверка в ${hhmm(c.startsAt)}).`;
    if (mine && gap < TRUANCY_LIMITS.selfCd)
      return `Начинать проверки можно не чаще раза в ${TRUANCY_LIMITS.selfCd} минут (ваша проверка в ${hhmm(c.startsAt)}).`;
    if (!mine && sameRoute && gap < TRUANCY_LIMITS.routeCd)
      return `Маршрут проверяют не чаще раза в ${TRUANCY_LIMITS.routeCd} минут (уже занят на ${hhmm(c.startsAt)}).`;
  }
  return null;
}

export interface TruancyBookingProblem {
  reason: string;
  /** Ближайшее время, когда можно начать (по МСК видно в тексте); null — в ближайшие 2 часа нельзя. */
  nextAt: Date | null;
}

/**
 * Можно ли забронировать: окно 1 минута … 2 часа, не больше двух броней, КД. existing — проверки вокруг
 * (±2 часа) и все брони автора.
 */
export function truancyBookingProblem(
  want: { authorId: string; routeId: number; startsAt: Date },
  existing: readonly TruancyBookedCheck[],
  now = new Date(),
): TruancyBookingProblem | null {
  const t = want.startsAt.getTime();
  const earliest = now.getTime() + TRUANCY_LIMITS.minAhead * MIN;
  const latest = now.getTime() + TRUANCY_LIMITS.maxAhead * MIN;
  const firstFree = (from: number): Date | null => {
    // Время в форме — до минуты: перебираем целые минуты.
    let x = Math.ceil(from / MIN) * MIN;
    for (; x <= latest; x += MIN) if (!cdConflict(want, x, existing)) return new Date(x);
    return null;
  };
  const held = existing.filter((c) => c.authorId === want.authorId && truancyHoldsSlot(c, now));
  if (held.length >= TRUANCY_LIMITS.bookings) {
    const frees = Math.min(...held.map((c) => truancyPlannedEnd(c.startsAt).getTime()));
    return {
      reason: `У вас уже ${held.length} брони: одновременно — не больше ${TRUANCY_LIMITS.bookings}. Слот освободится после отчёта, отмены или в ${hhmm(new Date(frees))}.`,
      nextAt: null,
    };
  }
  if (t < earliest)
    return {
      reason: `Бронируйте не позднее чем за ${TRUANCY_LIMITS.minAhead} минуту до начала.`,
      nextAt: firstFree(earliest),
    };
  if (t > latest)
    return {
      reason: `Бронируйте не раньше чем за ${TRUANCY_LIMITS.maxAhead / 60} часа до начала.`,
      nextAt: firstFree(earliest),
    };
  const cd = cdConflict(want, t, existing);
  if (cd) return { reason: cd, nextAt: firstFree(Math.max(earliest, t)) ?? firstFree(earliest) };
  return null;
}

/**
 * Время «ЧЧ:ММ» по Москве → ближайший такой момент не раньше чем минуту назад (после полуночи — завтра).
 */
export function parseTruancyStart(raw: unknown, now = new Date()): Date | null {
  const m = typeof raw === "string" ? /^(\d{2}):(\d{2})$/.exec(raw) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  const msk = new Date(now.getTime() + 3 * 3_600_000);
  let t = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate(), h, mm) - 3 * 3_600_000;
  if (t < now.getTime() - MIN) t += 24 * 3_600_000;
  return new Date(t);
}

// ---------------- Маршруты и настройки ----------------

export interface TruancyRouteDraft {
  number: number;
  points: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

/** Маршрут: номер и точки (по строке на точку). */
export function checkTruancyRoute(raw: unknown): TruancyRouteDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const number = Number(raw.number);
  if (!Number.isInteger(number) || number < 1 || number > TRUANCY_LIMITS.routeNumber)
    return `Номер маршрута — целое число от 1 до ${TRUANCY_LIMITS.routeNumber}.`;
  const list = Array.isArray(raw.points) ? raw.points.map(text) : text(raw.points).split("\n");
  const points = list.map((p) => p.trim()).filter(Boolean);
  if (!points.length) return "Впишите хотя бы одну точку маршрута.";
  if (points.length > TRUANCY_LIMITS.points) return `Не больше ${TRUANCY_LIMITS.points} точек.`;
  if (points.some((p) => p.length > TRUANCY_LIMITS.point))
    return `Точка — не длиннее ${TRUANCY_LIMITS.point} знаков.`;
  return { number, points };
}

export const parseTruancyPoints = (json: string | null | undefined): string[] => {
  try {
    const v: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
};

export interface TruancyRules {
  /** Канал «Проверка на прогулы»; null — без постов. */
  channelId: string | null;
  /** Статья устава за прогул: в проекте выговора. */
  article: string;
  note: string;
}

/** Статья за прогул — 5.2 внутреннего устава (решено 2026-12-11). */
export const DEFAULT_TRUANCY_RULES: TruancyRules = { channelId: null, article: "5.2 В.У.", note: "" };
/** Область в ems_norms (не длиннее 8 знаков). */
export const TRUANCY_RULES_SCOPE = "TRUANCY";
const DISCORD_ID = /^\d{17,20}$/;

export function checkTruancyRules(raw: unknown): TruancyRules | string {
  if (!isObj(raw)) return "Настройки не прочитаны.";
  const channelId = typeof raw.channelId === "string" && raw.channelId ? raw.channelId : null;
  if (channelId !== null && !DISCORD_ID.test(channelId)) return "Выберите канал из списка.";
  const article = text(raw.article);
  if (article.length > TRUANCY_LIMITS.article)
    return `Статья устава — не длиннее ${TRUANCY_LIMITS.article} знаков, например «5.2 В.У.».`;
  const note = text(raw.note);
  if (note.length > TRUANCY_LIMITS.note) return `Пояснение не длиннее ${TRUANCY_LIMITS.note} знаков.`;
  return { channelId, article, note };
}

export function parseTruancyRules(json: string | null | undefined): TruancyRules {
  if (!json) return structuredClone(DEFAULT_TRUANCY_RULES);
  try {
    const r = checkTruancyRules(JSON.parse(json));
    return typeof r === "string" ? structuredClone(DEFAULT_TRUANCY_RULES) : r;
  } catch {
    return structuredClone(DEFAULT_TRUANCY_RULES);
  }
}

// ---------------- Отчёт и сверка ----------------

export interface TruancyReportDraft {
  evidence: FormMediaAnswer;
  statics: string[];
  comment: string;
}

/** Отчёт: доказательства обязательны (файлы или ссылки), Static прогульщиков — по желанию. */
export function checkTruancyReport(raw: unknown, mediaKey: RegExp): TruancyReportDraft | string {
  if (!isObj(raw)) return "Форма не прочитана.";
  const statics = [...new Set(text(raw.statics).match(/\d+/g) ?? [])];
  if (statics.length > TRUANCY_LIMITS.statics) return `Не больше ${TRUANCY_LIMITS.statics} Static.`;
  if (statics.some((s) => s.length > 10)) return "Static — до 10 цифр.";
  const comment = text(raw.comment);
  if (comment.length > TRUANCY_LIMITS.comment)
    return `Комментарий не длиннее ${TRUANCY_LIMITS.comment} знаков.`;
  const v = isObj(raw.evidence) ? raw.evidence : {};
  const files = Array.isArray(v.files) ? [...new Set(v.files.filter((x) => typeof x === "string"))] : [];
  const links = Array.isArray(v.links) ? [...new Set(v.links.map(text).filter(Boolean))] : [];
  const videos = files.filter((f) => /\.(mp4|webm|mov)$/.test(f)).length;
  if (files.length - videos > TRUANCY_LIMITS.photos) return `Не больше ${TRUANCY_LIMITS.photos} скриншотов.`;
  if (videos > TRUANCY_LIMITS.videos) return `Не больше ${TRUANCY_LIMITS.videos} видео.`;
  if (links.length > TRUANCY_LIMITS.links) return `Не больше ${TRUANCY_LIMITS.links} ссылок.`;
  if (files.some((f) => !mediaKey.test(f))) return "Файл не найден: загрузите его заново.";
  if (links.some((l) => !/^https:\/\/\S{3,490}$/i.test(l))) return "Ссылка — адрес вида https://…";
  if (!files.length && !links.length) return "Приложите скриншоты проверки или ссылки на них.";
  return { evidence: { files, links }, statics, comment };
}

/** Итог сверки одного Static: ok — на выговор; остальное — почему нет. */
export type TruancyOutcome = "ok" | "unknown" | "absence" | "break" | "senior" | "self";

export const TRUANCY_OUTCOME_TITLE: Record<TruancyOutcome, string> = {
  ok: "Прошёл сверку",
  unknown: "Не найден по Static",
  absence: "В отпуске",
  break: "На перерыве",
  senior: "Старший состав или инструктор",
  self: "Автор отчёта",
};

export interface TruancyVerdict {
  staticId: string;
  outcome: TruancyOutcome;
  discordId: string | null;
  name: string | null;
  /** Пояснение: «IC-отпуск 10.12 12:00 – 14.12 12:00». */
  detail: string;
}

export interface TruancyPerson {
  discordId: string;
  name: string;
  staticId: string | null;
  /** Свободное посещение: старший состав (HighStaff, руководство, ранг 10+) и инструкторы. */
  senior: boolean;
}

export interface TruancyAbsence {
  subjectId: string;
  kind: string;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Сверка Static за время проверки [from, to]: найден ли сотрудник, не в отпуске и не на перерыве ли
 * (пересечение с одобренным отсутствием), не старший ли состав.
 */
export function verifyTruants(
  statics: readonly string[],
  period: { from: Date; to: Date; authorId: string },
  people: readonly TruancyPerson[],
  absences: readonly TruancyAbsence[],
  describe: (a: TruancyAbsence) => string = (a) => a.kind,
): TruancyVerdict[] {
  const byStatic = new Map(people.filter((p) => p.staticId).map((p) => [p.staticId!, p]));
  return statics.map((staticId) => {
    const p = byStatic.get(staticId);
    if (!p) return { staticId, outcome: "unknown", discordId: null, name: null, detail: "" };
    const base = { staticId, discordId: p.discordId, name: p.name };
    if (p.discordId === period.authorId) return { ...base, outcome: "self", detail: "" };
    const away = absences.find(
      (a) =>
        a.subjectId === p.discordId &&
        a.startsAt.getTime() < period.to.getTime() &&
        a.endsAt.getTime() > period.from.getTime(),
    );
    if (away)
      return { ...base, outcome: away.kind === "break" ? "break" : "absence", detail: describe(away) };
    if (p.senior) return { ...base, outcome: "senior", detail: "" };
    return { ...base, outcome: "ok", detail: "" };
  });
}

export const parseVerdicts = (json: string | null | undefined): TruancyVerdict[] => {
  try {
    const v: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(v)
      ? v.filter(
          (x): x is TruancyVerdict =>
            isObj(x) && typeof x.staticId === "string" && typeof x.outcome === "string",
        )
      : [];
  } catch {
    return [];
  }
};

// ---------------- Сообщение в канал ----------------

/** Цвет по фазе: янтарный — ждёт, зелёный — одобрено, красный — отклонено или просрочено, серый — отменено. */
const PHASE_COLOR: Record<TruancyPhase, number> = {
  waiting: 0xe3a857,
  active: 0xe3a857,
  overdue: 0xd9534f,
  review: 0xe3a857,
  approved: 0x4caf50,
  rejected: 0xd9534f,
  cancelled: 0x6b7280,
};

export const truancyLink = (id: number) => `/ems/truancy/${id}`;

export interface TruancyPostInput {
  id: number;
  phase: TruancyPhase;
  authorId: string;
  authorName: string;
  authorStatic: string | null;
  routeNumber: number;
  startsAt: Date;
  /** Конец: фактический (после отчёта) или плановый. */
  endsAt: Date;
  evidence: FormMediaAnswer | null;
  verdicts: TruancyVerdict[] | null;
  reviewerId: string | null;
  rejectReason: string | null;
}

/**
 * Сообщение о проверке в канале «Проверка на прогулы»: до отчёта — «Маршрут забронирован», после —
 * «Отчёт о проверке на прогулы». Бот правит одно и то же сообщение.
 */
export function truancyPost(c: TruancyPostInput): OutboxMessage {
  const report = c.evidence !== null && c.phase !== "cancelled" && c.verdicts !== null;
  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: "Сотрудник", value: `${c.authorName} (<@${c.authorId}>)`, inline: true },
    { name: "Статик", value: c.authorStatic ?? "—", inline: true },
    { name: "Маршрут", value: `№${c.routeNumber}`, inline: true },
    { name: "Время проверки", value: `${truancyTimeRange(c.startsAt, c.endsAt)} МСК`, inline: true },
  ];
  if (report) {
    const links = c.evidence!.links.slice(0, 10).map((l, i) => `[Ссылка ${i + 1}](${l})`);
    const files = c.evidence!.files.length ? [`файлов на сайте: ${c.evidence!.files.length}`] : [];
    fields.push({ name: "Доказательства", value: [...links, ...files].join(", ").slice(0, 1024) || "—" });
    const truants = c.verdicts!.map((v) =>
      v.discordId ? `<@${v.discordId}>` : `Static ${v.staticId} (не найден)`,
    );
    fields.push({
      name: "Выявленные прогульщики",
      value: truants.join(", ").slice(0, 1024) || "Не выявлены",
    });
  }
  fields.push({ name: "Статус", value: TRUANCY_PHASE_TITLE[c.phase] });
  if (c.reviewerId && (c.phase === "approved" || c.phase === "rejected"))
    fields.push({ name: c.phase === "approved" ? "Одобрил(а)" : "Отклонил(а)", value: `<@${c.reviewerId}>` });
  if (c.phase === "rejected" && c.rejectReason)
    fields.push({ name: "Причина", value: c.rejectReason.slice(0, 1024) });
  return {
    embeds: [
      {
        title: report ? "Отчёт о проверке на прогулы" : "Маршрут забронирован",
        url: truancyLink(c.id),
        color: PHASE_COLOR[c.phase],
        fields,
        footer: { text: `Проверка №${c.id}` },
      },
    ],
    buttons: [{ label: "Открыть на сайте", url: truancyLink(c.id) }],
  };
}
