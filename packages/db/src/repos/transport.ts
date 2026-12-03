/** Транспорт семьи: каталог машин и брони (database/transport.py старого бота). */
import { compareIds, dumpsPy } from "@shelby/core";
import { and, asc, count, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { vehicleBookings as bookings, vehicles } from "../schema";

export type VehicleRow = typeof vehicles.$inferSelect;
export type VehicleBookingRow = typeof bookings.$inferSelect;
/** Активная бронь с названием и типом машины. */
export type ActiveBookingRow = VehicleBookingRow & { vehicleName: string; vehicleKind: string | null };

/** DELETED — удалена из каталога, но история броней остаётся. */
const ACTIVE_STATUSES = ["ACTIVE", "REPAIR"];

// ---------- каталог ----------

export async function addVehicle(
  db: Db,
  vehicle: { name: string; kind?: string | null; plate?: string | null },
): Promise<number> {
  const [result] = await db
    .insert(vehicles)
    .values({
      name: vehicle.name,
      kind: vehicle.kind ?? null,
      plate: vehicle.plate ?? null,
      status: "ACTIVE",
      createdAt: nowIso(),
    })
    .$returningId();
  return result!.id;
}

export async function getVehicle(db: Db, vehicleId: number): Promise<VehicleRow | null> {
  const [row] = await db.select().from(vehicles).where(eq(vehicles.id, vehicleId)).limit(1);
  return row ?? null;
}

/** Каталог (без удалённых) в порядке добавления. */
export async function listVehicles(db: Db): Promise<VehicleRow[]> {
  return db
    .select()
    .from(vehicles)
    .where(inArray(vehicles.status, ACTIVE_STATUSES))
    .orderBy(asc(vehicles.id));
}

export async function updateVehicle(
  db: Db,
  vehicleId: number,
  values: { name: string; kind: string | null; plate: string | null },
): Promise<boolean> {
  const [result] = await db.update(vehicles).set(values).where(eq(vehicles.id, vehicleId));
  return result.affectedRows > 0;
}

export async function setVehicleRoles(db: Db, vehicleId: number, roleIds: string[]): Promise<void> {
  const value = roleIds.length > 0 ? dumpsPy([...roleIds].sort(compareIds).map((id) => BigInt(id))) : null;
  await db.update(vehicles).set({ roleIds: value }).where(eq(vehicles.id, vehicleId));
}

/** ACTIVE / REPAIR / DELETED. Машину с активной бронью сначала нужно освободить. */
export async function setVehicleStatus(db: Db, vehicleId: number, status: string): Promise<boolean> {
  const [result] = await db
    .update(vehicles)
    .set({ status })
    .where(and(eq(vehicles.id, vehicleId), isNull(vehicles.bookingId)));
  return result.affectedRows > 0;
}

// ---------- брони ----------

/**
 * Бронирует машину. Возвращает [id брони, null] или [null, причина: "limit" | "busy"].
 *
 * Сначала машина захватывается одним условным UPDATE (booking_id = 0, пока брони нет): из двух
 * одновременных броней проходит одна, проигравшая ничего не записывает. Потом в той же транзакции
 * создаётся бронь и её id записывается в машину.
 */
export async function bookVehicle(
  db: Db,
  vehicleId: number,
  userId: string,
  options: { endsAt: string; limit: number; at?: string },
): Promise<[number, null] | [null, "limit" | "busy"]> {
  const started = options.at ?? nowIso();
  return db.transaction(async (tx) => {
    const [held] = await tx
      .select({ n: count() })
      .from(bookings)
      .where(and(eq(bookings.userId, userId), isNull(bookings.releasedAt)));
    if (options.limit && (held?.n ?? 0) >= options.limit) return [null, "limit"];
    const [claimed] = await tx
      .update(vehicles)
      .set({ bookingId: 0 })
      .where(and(eq(vehicles.id, vehicleId), isNull(vehicles.bookingId), eq(vehicles.status, "ACTIVE")));
    if (!claimed.affectedRows) return [null, "busy"];
    const [inserted] = await tx
      .insert(bookings)
      .values({ vehicleId, userId, startedAt: started, endsAt: options.endsAt })
      .$returningId();
    const bookingId = inserted!.id;
    await tx.update(vehicles).set({ bookingId }).where(eq(vehicles.id, vehicleId));
    return [bookingId, null];
  });
}

export async function getBooking(db: Db, bookingId: number): Promise<VehicleBookingRow | null> {
  const [row] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  return row ?? null;
}

/** Активные брони с названием машины: все или одного человека. Раньше заканчивающиеся — первыми. */
export async function activeBookings(db: Db, userId: string | null = null): Promise<ActiveBookingRow[]> {
  const where =
    userId === null
      ? isNull(bookings.releasedAt)
      : and(isNull(bookings.releasedAt), eq(bookings.userId, userId));
  const rows = await db
    .select({ booking: bookings, vehicleName: vehicles.name, vehicleKind: vehicles.kind })
    .from(bookings)
    .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
    .where(where)
    .orderBy(asc(bookings.endsAt));
  return rows.map((r) => ({ ...r.booking, vehicleName: r.vehicleName, vehicleKind: r.vehicleKind }));
}

/** Освобождает бронь. Из двух одновременных освобождений (кнопка и истечение) проходит одно. */
export async function releaseBooking(
  db: Db,
  bookingId: number,
  options: { by: string | null; reason: string; at?: string },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [changed] = await tx
      .update(bookings)
      .set({ releasedAt: options.at ?? nowIso(), releasedBy: options.by, releaseReason: options.reason })
      .where(and(eq(bookings.id, bookingId), isNull(bookings.releasedAt)));
    if (changed.affectedRows) {
      await tx.update(vehicles).set({ bookingId: null }).where(eq(vehicles.bookingId, bookingId));
    }
    return changed.affectedRows > 0;
  });
}

export async function extendBooking(db: Db, bookingId: number, endsAt: string): Promise<boolean> {
  const [result] = await db
    .update(bookings)
    .set({ endsAt, reminded: 0 })
    .where(and(eq(bookings.id, bookingId), isNull(bookings.releasedAt)));
  return result.affectedRows > 0;
}

export async function expiredBookings(db: Db, now: string): Promise<VehicleBookingRow[]> {
  return db
    .select()
    .from(bookings)
    .where(and(isNull(bookings.releasedAt), lte(bookings.endsAt, now)));
}

/** Активные брони, которые закончатся раньше before, а напоминание ещё не отправлено. */
export async function bookingsToRemind(db: Db, before: string): Promise<VehicleBookingRow[]> {
  return db
    .select()
    .from(bookings)
    .where(and(isNull(bookings.releasedAt), eq(bookings.reminded, 0), lte(bookings.endsAt, before)));
}

export async function markBookingReminded(db: Db, bookingId: number): Promise<boolean> {
  const [result] = await db
    .update(bookings)
    .set({ reminded: 1 })
    .where(and(eq(bookings.id, bookingId), eq(bookings.reminded, 0)));
  return result.affectedRows > 0;
}

export async function vehicleHistory(db: Db, vehicleId: number, limit = 5): Promise<VehicleBookingRow[]> {
  return db
    .select()
    .from(bookings)
    .where(eq(bookings.vehicleId, vehicleId))
    .orderBy(desc(bookings.startedAt), desc(bookings.id))
    .limit(limit);
}
