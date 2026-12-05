/**
 * Д7 «Рейтинги, премии» и В6 «Доска почёта» (этап 11, часть 2): принятые недельники недели, премии недели
 * (места, ручные исключения, утверждение со снимком), недели во фракции, победители недели. Права — на
 * сайте (`emsCan`, объект `ratings`).
 */
import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { Db } from "../client";
import {
  emsForms,
  emsHonor,
  emsMembers,
  emsPremiumOverrides,
  emsPremiumWeeks,
  emsServiceSince,
  emsSubmissions,
} from "../schema";

export type EmsHonorRow = typeof emsHonor.$inferSelect;
export type EmsPremiumWeekRow = typeof emsPremiumWeeks.$inferSelect;
export type EmsPremiumOverrideRow = typeof emsPremiumOverrides.$inferSelect;
const DAY_MS = 24 * 3_600_000;

/**
 * Принятые недельники недели (week.start — понедельник 00:00 МСК). Недельник относится к неделе, окно
 * которой (с четверга) открылось до подачи: подан с четверга этой недели до четверга следующей.
 */
export async function listApprovedWeeklies(db: Db, week: { start: Date }) {
  const from = new Date(week.start.getTime() + 3 * DAY_MS);
  return db
    .select({ submission: emsSubmissions, department: emsForms.department })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(
      and(
        eq(emsForms.rightsObject, "reports"),
        eq(emsForms.reportKind, "weekly"),
        eq(emsSubmissions.status, "approved"),
        gte(emsSubmissions.createdAt, from),
        lt(emsSubmissions.createdAt, new Date(from.getTime() + 7 * DAY_MS)),
      ),
    )
    .orderBy(asc(emsSubmissions.id));
}

// ---------------- Премии ----------------

export const getPremiumWeek = async (db: Db, weekKey: string): Promise<EmsPremiumWeekRow | null> =>
  (await db.select().from(emsPremiumWeeks).where(eq(emsPremiumWeeks.weekKey, weekKey)).limit(1))[0] ?? null;

/** Места по отделам (JSON). Утверждённую неделю не меняет — "approved". */
export async function savePremiumPlaces(
  db: Db,
  input: { weekKey: string; places: string; actorId: string },
  now = new Date(),
): Promise<"ok" | "approved"> {
  const week = await getPremiumWeek(db, input.weekKey);
  if (week?.status === "approved") return "approved";
  await db
    .insert(emsPremiumWeeks)
    .values({
      weekKey: input.weekKey,
      places: input.places,
      status: "draft",
      updatedBy: input.actorId,
      updatedAt: now,
    })
    .onDuplicateKeyUpdate({ set: { places: input.places, updatedBy: input.actorId, updatedAt: now } });
  return "ok";
}

export const listPremiumOverrides = (db: Db, weekKey: string): Promise<EmsPremiumOverrideRow[]> =>
  db
    .select()
    .from(emsPremiumOverrides)
    .where(eq(emsPremiumOverrides.weekKey, weekKey))
    .orderBy(asc(emsPremiumOverrides.createdAt));

/** Ручное исключение (одно на человека в неделе — новое заменяет старое) или его снятие (action null). */
export async function setPremiumOverride(
  db: Db,
  input: {
    weekKey: string;
    userId: string;
    action: "add" | "remove" | null;
    reason: string;
    actorId: string;
  },
  now = new Date(),
): Promise<"ok" | "approved"> {
  if ((await getPremiumWeek(db, input.weekKey))?.status === "approved") return "approved";
  if (input.action === null) {
    await db
      .delete(emsPremiumOverrides)
      .where(
        and(eq(emsPremiumOverrides.weekKey, input.weekKey), eq(emsPremiumOverrides.userId, input.userId)),
      );
    return "ok";
  }
  const values = {
    weekKey: input.weekKey,
    userId: input.userId,
    action: input.action,
    reason: input.reason,
    actorId: input.actorId,
    createdAt: now,
  };
  await db
    .insert(emsPremiumOverrides)
    .values(values)
    .onDuplicateKeyUpdate({
      set: { action: input.action, reason: input.reason, actorId: input.actorId, createdAt: now },
    });
  return "ok";
}

/** Утвердить список (снимок строк) или вернуть в черновик (lines null). */
export async function approvePremiumWeek(
  db: Db,
  input: { weekKey: string; lines: string | null; places: string; actorId: string },
  now = new Date(),
): Promise<"ok" | "same"> {
  const week = await getPremiumWeek(db, input.weekKey);
  const approve = input.lines !== null;
  if ((week?.status === "approved") === approve) return "same";
  const set = approve
    ? { status: "approved", lines: input.lines, approvedBy: input.actorId, approvedAt: now }
    : { status: "draft", lines: null, approvedBy: null, approvedAt: null };
  await db
    .insert(emsPremiumWeeks)
    .values({
      weekKey: input.weekKey,
      places: input.places,
      updatedBy: input.actorId,
      updatedAt: now,
      ...set,
    })
    .onDuplicateKeyUpdate({ set: { ...set, updatedBy: input.actorId, updatedAt: now } });
  return "ok";
}

// ---------------- Недели во фракции ----------------

/** С какой даты считать недели: заданная руководством, иначе — вход на сервер EMS. */
export async function serviceSinceOf(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, { since: Date | null; manual: boolean }>> {
  const out = new Map<string, { since: Date | null; manual: boolean }>();
  if (!ids.length) return out;
  const [manual, members] = await Promise.all([
    db
      .select()
      .from(emsServiceSince)
      .where(inArray(emsServiceSince.discordId, [...ids])),
    db
      .select({ discordId: emsMembers.discordId, joinedAt: emsMembers.joinedAt })
      .from(emsMembers)
      .where(inArray(emsMembers.discordId, [...ids])),
  ]);
  for (const m of members) out.set(m.discordId, { since: m.joinedAt, manual: false });
  for (const m of manual) out.set(m.discordId, { since: m.since, manual: true });
  return out;
}

/** Задать дату отсчёта недель (since) или вернуть дату входа на сервер (null). */
export async function setServiceSince(
  db: Db,
  input: { discordId: string; since: Date | null; actorId: string },
  now = new Date(),
): Promise<void> {
  if (!input.since) {
    await db.delete(emsServiceSince).where(eq(emsServiceSince.discordId, input.discordId));
    return;
  }
  await db
    .insert(emsServiceSince)
    .values({ discordId: input.discordId, since: input.since, setBy: input.actorId, updatedAt: now })
    .onDuplicateKeyUpdate({ set: { since: input.since, setBy: input.actorId, updatedAt: now } });
}

// ---------------- Доска почёта ----------------

/** Выбрать (или заменить) победителя недели отдела. */
export async function saveHonor(
  db: Db,
  input: {
    weekKey: string;
    department: string;
    userId: string;
    userName: string;
    staticId: string | null;
    photo: string | null;
    description: string;
    actorId: string;
  },
  now = new Date(),
): Promise<EmsHonorRow> {
  const set = {
    userId: input.userId,
    userName: input.userName,
    staticId: input.staticId,
    photo: input.photo,
    description: input.description,
    chosenBy: input.actorId,
    updatedAt: now,
  };
  await db
    .insert(emsHonor)
    .values({ weekKey: input.weekKey, department: input.department, ...set, createdAt: now })
    .onDuplicateKeyUpdate({ set });
  return (await listHonor(db, { weekKey: input.weekKey })).find((h) => h.department === input.department)!;
}

/** Победители: недели weekKey или все (новые сверху). */
export const listHonor = (db: Db, f: { weekKey?: string; limit?: number } = {}): Promise<EmsHonorRow[]> =>
  db
    .select()
    .from(emsHonor)
    .where(f.weekKey ? eq(emsHonor.weekKey, f.weekKey) : undefined)
    .orderBy(desc(emsHonor.weekKey), asc(emsHonor.department))
    .limit(f.limit ?? 500);

/** Недели, за которые есть победители — для архива. */
export async function listHonorWeeks(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ weekKey: emsHonor.weekKey })
    .from(emsHonor)
    .orderBy(desc(emsHonor.weekKey))
    .limit(200);
  return rows.map((r) => r.weekKey);
}

/** Последний победитель отдела — для карточки на главной EMS. */
export const latestHonor = async (db: Db, department: string): Promise<EmsHonorRow | null> =>
  (
    await db
      .select()
      .from(emsHonor)
      .where(eq(emsHonor.department, department))
      .orderBy(desc(emsHonor.weekKey))
      .limit(1)
  )[0] ?? null;
