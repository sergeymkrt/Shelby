/**
 * Дежурства (Д9; этап 10, часть 3). Одно открытое дежурство у человека — уникальный open_user_id.
 * Забытое закрывает бот EMS через N часов (closeStaleEmsDuties). Время исправляют HAD и HighStaff —
 * проверку прав и запись в журнал делает сайт.
 */
import {
  DUTY_RULES_SCOPE,
  type DutyHospital,
  type DutyKind,
  type DutyRules,
  dutyMinutes,
  dutyTitle,
  isDutyHospital,
  minutesText,
  parseDutyRules,
} from "@shelby/core/site";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "../client";
import { emsDuties } from "../schema";
import { getEmsNorms } from "./norms";
import { notify } from "./site";

export type EmsDutyRow = typeof emsDuties.$inferSelect;
export const DUTY_LINK = "/ems/work/duty";

/** Настройки (Ж4); не задавали — по умолчанию, версия 0. */
export async function getDutyRules(db: Db): Promise<{ version: number; rules: DutyRules }> {
  const row = await getEmsNorms(db, DUTY_RULES_SCOPE);
  return { version: row?.version ?? 0, rules: parseDutyRules(row?.data) };
}

export const getEmsDuty = async (db: Db, id: number): Promise<EmsDutyRow | null> =>
  (await db.select().from(emsDuties).where(eq(emsDuties.id, id)))[0] ?? null;

export const getOpenEmsDuty = async (db: Db, userId: string): Promise<EmsDutyRow | null> =>
  (await db.select().from(emsDuties).where(eq(emsDuties.openUserId, userId)))[0] ?? null;

/** Начать: если уже идёт своё дежурство — «open». */
export async function startEmsDuty(
  db: Db,
  input: {
    userId: string;
    userName: string;
    department: string;
    hospital: DutyHospital | "";
    kind: DutyKind;
  },
  now = new Date(),
): Promise<EmsDutyRow | "open"> {
  const [res] = await db
    .insert(emsDuties)
    .ignore()
    .values({
      userId: input.userId,
      userName: input.userName.slice(0, 100),
      department: input.department.slice(0, 8),
      hospital: input.hospital,
      kind: input.kind,
      startedAt: now,
      openUserId: input.userId,
      createdAt: now,
    });
  if (!res.affectedRows) return "open";
  return (await getEmsDuty(db, res.insertId))!;
}

/** Завершить своё идущее дежурство; нет такого — «none». */
export async function endEmsDuty(db: Db, userId: string, now = new Date()): Promise<EmsDutyRow | "none"> {
  return db.transaction(async (tx) => {
    const [open] = await tx.select().from(emsDuties).where(eq(emsDuties.openUserId, userId)).for("update");
    if (!open) return "none";
    const endedAt =
      now.getTime() > open.startedAt.getTime() ? now : new Date(open.startedAt.getTime() + 1000);
    await tx.update(emsDuties).set({ endedAt, openUserId: null }).where(eq(emsDuties.id, open.id));
    return { ...open, endedAt, openUserId: null };
  });
}

/**
 * Снять сотрудника с идущего дежурства (№117): закрыть сейчас, с отметкой кто и почему; сотруднику —
 * уведомление. Нет идущего — "none".
 */
export async function stopEmsDuty(
  db: Db,
  input: { userId: string; reason: string; actorId: string; actorName: string },
  now = new Date(),
): Promise<EmsDutyRow | "none"> {
  return db.transaction(async (tx) => {
    const [open] = await tx
      .select()
      .from(emsDuties)
      .where(eq(emsDuties.openUserId, input.userId))
      .for("update");
    if (!open) return "none";
    const endedAt =
      now.getTime() > open.startedAt.getTime() ? now : new Date(open.startedAt.getTime() + 1000);
    await tx
      .update(emsDuties)
      .set({
        endedAt,
        openUserId: null,
        editedBy: input.actorId,
        editedAt: now,
        editReason: input.reason.slice(0, 500),
      })
      .where(eq(emsDuties.id, open.id));
    await notify(
      tx,
      {
        recipients: [open.userId],
        category: "system",
        group: "mine_duty",
        title: `Вас сняли с дежурства: ${dutyTitle(open)}`,
        body: `Снял(а) ${input.actorName}. Причина: ${input.reason}`,
        link: DUTY_LINK,
      },
      now,
    );
    return (await getEmsDuty(tx, open.id))!;
  });
}

/** Кто сейчас дежурит: по больнице, раньше начавшие — выше. */
export async function listOpenEmsDuties(db: Db): Promise<EmsDutyRow[]> {
  return db.select().from(emsDuties).where(isNotNull(emsDuties.openUserId)).orderBy(asc(emsDuties.startedAt));
}

export interface DutyFilters {
  userId?: string;
  departments?: readonly string[];
  hospital?: string;
  kind?: DutyKind;
  from?: Date;
  to?: Date;
  limit?: number;
}

/** Дежурства, задевающие промежуток [from, to): новые сверху. */
export async function listEmsDuties(db: Db, f: DutyFilters = {}): Promise<EmsDutyRow[]> {
  const where: SQL[] = [];
  if (f.userId) where.push(eq(emsDuties.userId, f.userId));
  if (f.departments) {
    if (!f.departments.length) return [];
    where.push(inArray(emsDuties.department, [...f.departments]));
  }
  if (f.hospital && isDutyHospital(f.hospital)) where.push(eq(emsDuties.hospital, f.hospital));
  if (f.kind) where.push(eq(emsDuties.kind, f.kind));
  if (f.to) where.push(lt(emsDuties.startedAt, f.to));
  if (f.from) where.push(or(isNull(emsDuties.endedAt), gt(emsDuties.endedAt, f.from))!);
  return db
    .select()
    .from(emsDuties)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(emsDuties.startedAt), desc(emsDuties.id))
    .limit(Math.min(f.limit ?? 200, 500));
}

/** Минуты дежурств человека в окне (идущее — до now). */
export async function emsDutyMinutes(
  db: Db,
  userId: string,
  window: { start: Date; end: Date },
  now = new Date(),
): Promise<number> {
  const rows = await listEmsDuties(db, { userId, from: window.start, to: window.end, limit: 500 });
  return dutyMinutes(rows, window, now);
}

/**
 * Исправить время (HAD, HighStaff): открытое — закрывается. Накладка с другим дежурством того же
 * человека — «overlap». Сотруднику — уведомление.
 */
export async function fixEmsDuty(
  db: Db,
  input: { id: number; startedAt: Date; endedAt: Date; reason: string; actorId: string; actorName: string },
  now = new Date(),
): Promise<EmsDutyRow | "missing" | "overlap"> {
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(emsDuties).where(eq(emsDuties.id, input.id)).for("update");
    if (!d) return "missing";
    const [clash] = await tx
      .select({ id: emsDuties.id })
      .from(emsDuties)
      .where(
        and(
          eq(emsDuties.userId, d.userId),
          ne(emsDuties.id, d.id),
          lt(emsDuties.startedAt, input.endedAt),
          or(isNull(emsDuties.endedAt), gt(emsDuties.endedAt, input.startedAt)),
        ),
      )
      .limit(1);
    if (clash) return "overlap";
    await tx
      .update(emsDuties)
      .set({
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        openUserId: null,
        editedBy: input.actorId,
        editedAt: now,
        editReason: input.reason.slice(0, 500),
      })
      .where(eq(emsDuties.id, d.id));
    await notify(
      tx,
      {
        recipients: [d.userId],
        category: "system",
        group: "mine_duty",
        title: `Время дежурства исправлено: ${dutyTitle(d)}`,
        body: `Исправил(а) ${input.actorName}. Причина: ${input.reason}`,
        link: DUTY_LINK,
      },
      now,
    );
    return (await getEmsDuty(tx, d.id))!;
  });
}

/**
 * Закрыть забытые дежурства (бот EMS): идущие дольше autoCloseHours закрываются концом
 * «начало + N часов» с пометкой; сотруднику — уведомление.
 */
export async function closeStaleEmsDuties(db: Db, now = new Date()): Promise<number> {
  const { rules } = await getDutyRules(db);
  const limitMs = rules.autoCloseHours * 3_600_000;
  const stale = await db
    .select()
    .from(emsDuties)
    .where(and(isNotNull(emsDuties.openUserId), lte(emsDuties.startedAt, new Date(now.getTime() - limitMs))));
  let closed = 0;
  for (const d of stale) {
    await db.transaction(async (tx) => {
      const [lock] = await tx.select().from(emsDuties).where(eq(emsDuties.id, d.id)).for("update");
      if (!lock?.openUserId || lock.startedAt.getTime() > now.getTime() - limitMs) return;
      const endedAt = new Date(lock.startedAt.getTime() + limitMs);
      await tx
        .update(emsDuties)
        .set({ endedAt, openUserId: null, autoClosed: true })
        .where(eq(emsDuties.id, lock.id));
      await notify(
        tx,
        {
          recipients: [lock.userId],
          category: "system",
          group: "mine_duty",
          title: "Дежурство закрыто автоматически",
          body: `Вы не завершили дежурство: оно закрыто через ${minutesText(rules.autoCloseHours * 60)}. Если время другое — обратитесь к HAD или HighStaff отдела.`,
          link: DUTY_LINK,
          dedupeKey: `duty:${lock.id}:auto`,
        },
        now,
      );
      closed++;
    });
  }
  return closed;
}
