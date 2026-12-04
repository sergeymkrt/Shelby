/**
 * Лицензии парамедика (Б5): реестр, выдача, продление и отзыв. Каждое действие — строка истории и запись
 * в журнале действий (ems_audit_log). Срок — из ems_settings (`licenses.term_days`).
 */
import { type LicenseHolderInput, licenseExpiry, licenseNumber } from "@shelby/core/site";
import { asc, desc, eq, or } from "drizzle-orm";
import type { Db } from "../client";
import { emsLicenseEvents, emsLicenses } from "../schema";
import { writeEmsAudit } from "./ems";

export type EmsLicenseRow = typeof emsLicenses.$inferSelect;
export type EmsLicenseEventRow = typeof emsLicenseEvents.$inferSelect;

/** Реестр целиком: лицензий немного (сотни), поиск и фильтры — на странице. Новые сверху. */
export async function listEmsLicenses(db: Db): Promise<EmsLicenseRow[]> {
  return db.select().from(emsLicenses).orderBy(desc(emsLicenses.id));
}

export async function getEmsLicense(db: Db, id: number): Promise<EmsLicenseRow | null> {
  const [row] = await db.select().from(emsLicenses).where(eq(emsLicenses.id, id)).limit(1);
  return row ?? null;
}

/** Лицензии человека: по Discord ID или по Static (если Discord ID при выдаче не указали). */
export async function listMyEmsLicenses(db: Db, discordId: string, staticId: string | null) {
  return db
    .select()
    .from(emsLicenses)
    .where(
      staticId
        ? or(eq(emsLicenses.holderId, discordId), eq(emsLicenses.staticId, staticId))
        : eq(emsLicenses.holderId, discordId),
    )
    .orderBy(desc(emsLicenses.id));
}

export async function listEmsLicenseEvents(db: Db, licenseId: number): Promise<EmsLicenseEventRow[]> {
  return db
    .select()
    .from(emsLicenseEvents)
    .where(eq(emsLicenseEvents.licenseId, licenseId))
    .orderBy(asc(emsLicenseEvents.id));
}

export async function issueEmsLicense(
  db: Db,
  input: LicenseHolderInput,
  termDays: number,
  by: string,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    const expiresAt = licenseExpiry(termDays, now);
    const [res] = await tx.insert(emsLicenses).values({
      holderName: input.name,
      staticId: input.staticId,
      holderId: input.discordId,
      note: input.note,
      issuedAt: now,
      issuedBy: by,
      expiresAt,
    });
    const id = res.insertId;
    await tx
      .insert(emsLicenseEvents)
      .values({ licenseId: id, action: "issue", at: now, by, expiresAt, comment: input.note || null });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "license.issue",
        objectType: "license",
        objectId: String(id),
        newValue: { ...input, expiresAt: expiresAt.toISOString() },
        summary: `Лицензия №${licenseNumber(id)}: выдана ${input.name} (Static ${input.staticId}) на ${termDays} дн.`,
      },
      now,
    );
    return id;
  });
}

export type LicenseChange = { ok: true; expiresAt?: Date } | { ok: false; reason: "missing" | "revoked" };

/** Продлить: срок прибавляется к концу текущего (если он не прошёл), иначе — от сейчас. Отозванную — нельзя. */
export async function renewEmsLicense(
  db: Db,
  id: number,
  termDays: number,
  by: string,
  now = new Date(),
): Promise<LicenseChange> {
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(emsLicenses).where(eq(emsLicenses.id, id)).for("update");
    if (!l) return { ok: false, reason: "missing" } as const;
    if (l.revokedAt) return { ok: false, reason: "revoked" } as const;
    const expiresAt = licenseExpiry(termDays, now, l.expiresAt);
    await tx.update(emsLicenses).set({ expiresAt }).where(eq(emsLicenses.id, id));
    await tx.insert(emsLicenseEvents).values({ licenseId: id, action: "renew", at: now, by, expiresAt });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "license.renew",
        objectType: "license",
        objectId: String(id),
        oldValue: l.expiresAt.toISOString(),
        newValue: expiresAt.toISOString(),
        summary: `Лицензия №${licenseNumber(id)} (${l.holderName}) продлена на ${termDays} дн.`,
      },
      now,
    );
    return { ok: true, expiresAt } as const;
  });
}

export async function revokeEmsLicense(
  db: Db,
  id: number,
  reason: string,
  by: string,
  now = new Date(),
): Promise<LicenseChange> {
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(emsLicenses).where(eq(emsLicenses.id, id)).for("update");
    if (!l) return { ok: false, reason: "missing" } as const;
    if (l.revokedAt) return { ok: false, reason: "revoked" } as const;
    await tx
      .update(emsLicenses)
      .set({ revokedAt: now, revokedBy: by, revokeReason: reason })
      .where(eq(emsLicenses.id, id));
    await tx
      .insert(emsLicenseEvents)
      .values({ licenseId: id, action: "revoke", at: now, by, expiresAt: null, comment: reason });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "license.revoke",
        objectType: "license",
        objectId: String(id),
        newValue: { reason },
        summary: `Лицензия №${licenseNumber(id)} (${l.holderName}) отозвана: ${reason}`,
      },
      now,
    );
    return { ok: true } as const;
  });
}
