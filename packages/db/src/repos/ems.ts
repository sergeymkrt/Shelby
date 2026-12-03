/**
 * EMS: кэш участников и ролей Discord-сервера EMS (пишет бот EMS) и настройки EMS (пишет сайт).
 * Сайт читает отсюда, кто человек на сервере EMS; в Discord сам не ходит.
 */
import { parseEmsNick } from "@shelby/core/site";
import { and, asc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { emsMemberRoles, emsMembers, emsRoles, emsSettings } from "../schema";

const CHUNK = 500;
const chunks = <T>(items: readonly T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

// ---------------- Участники ----------------

/** Участник сервера EMS, как его видит бот. */
export interface EmsMemberSnapshot {
  discordId: string;
  username: string;
  globalName: string | null;
  serverNick: string | null;
  avatarUrl: string | null;
  joinedAt: Date | null;
  roleIds: readonly string[];
}

function memberRow(m: EmsMemberSnapshot, now: Date) {
  const nick = parseEmsNick(m.serverNick);
  return {
    discordId: m.discordId,
    username: m.username.slice(0, 64),
    globalName: m.globalName?.slice(0, 64) ?? null,
    serverNick: m.serverNick?.slice(0, 64) ?? null,
    avatarUrl: m.avatarUrl?.slice(0, 255) ?? null,
    nickPrefix: nick.prefix?.slice(0, 64) ?? null,
    firstName: nick.firstName?.slice(0, 64) ?? null,
    lastName: nick.lastName?.slice(0, 64) ?? null,
    staticId: nick.staticId,
    nickIssues: nick.issues.join(","),
    joinedAt: m.joinedAt,
    leftAt: null,
    updatedAt: now,
  };
}

const MEMBER_UPDATE = {
  username: sql`values(${emsMembers.username})`,
  globalName: sql`values(${emsMembers.globalName})`,
  serverNick: sql`values(${emsMembers.serverNick})`,
  avatarUrl: sql`values(${emsMembers.avatarUrl})`,
  nickPrefix: sql`values(${emsMembers.nickPrefix})`,
  firstName: sql`values(${emsMembers.firstName})`,
  lastName: sql`values(${emsMembers.lastName})`,
  staticId: sql`values(${emsMembers.staticId})`,
  nickIssues: sql`values(${emsMembers.nickIssues})`,
  joinedAt: sql`values(${emsMembers.joinedAt})`,
  leftAt: sql`null`,
  updatedAt: sql`values(${emsMembers.updatedAt})`,
};

async function writeMembers(tx: Db, members: readonly EmsMemberSnapshot[], now: Date) {
  for (const part of chunks(members)) {
    await tx
      .insert(emsMembers)
      .values(part.map((m) => memberRow(m, now)))
      .onDuplicateKeyUpdate({ set: MEMBER_UPDATE });
    const ids = part.map((m) => m.discordId);
    await tx.delete(emsMemberRoles).where(inArray(emsMemberRoles.discordId, ids));
    const roles = part.flatMap((m) =>
      [...new Set(m.roleIds)].map((roleId) => ({ discordId: m.discordId, roleId })),
    );
    for (const r of chunks(roles, 1000)) await tx.insert(emsMemberRoles).values(r);
  }
}

/** Участник зашёл или изменился (ник, роли, аватар): запись и роли целиком. */
export async function upsertEmsMember(db: Db, member: EmsMemberSnapshot, now = new Date()): Promise<void> {
  await db.transaction((tx) => writeMembers(tx, [member], now));
}

/** Участник ушёл с сервера: помечаем, роли снимаем, запись оставляем. */
export async function markEmsMemberLeft(db: Db, discordId: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(emsMembers)
      .set({ leftAt: now, updatedAt: now })
      .where(and(eq(emsMembers.discordId, discordId), isNull(emsMembers.leftAt)));
    await tx.delete(emsMemberRoles).where(eq(emsMemberRoles.discordId, discordId));
  });
}

/**
 * Полная сверка: на сервере ровно эти участники. Остальные, кто числился на сервере, помечаются ушедшими.
 * Возвращает, сколько записано и сколько помечено ушедшими.
 */
export async function syncEmsMembers(
  db: Db,
  members: readonly EmsMemberSnapshot[],
  now = new Date(),
): Promise<{ written: number; left: number }> {
  return db.transaction(async (tx) => {
    await writeMembers(tx, members, now);
    const present = members.map((m) => m.discordId);
    const gone = await tx
      .select({ discordId: emsMembers.discordId })
      .from(emsMembers)
      .where(
        present.length
          ? and(isNull(emsMembers.leftAt), notInArray(emsMembers.discordId, present))
          : isNull(emsMembers.leftAt),
      );
    const goneIds = gone.map((g) => g.discordId);
    for (const part of chunks(goneIds)) {
      await tx
        .update(emsMembers)
        .set({ leftAt: now, updatedAt: now })
        .where(inArray(emsMembers.discordId, part));
      await tx.delete(emsMemberRoles).where(inArray(emsMemberRoles.discordId, part));
    }
    return { written: members.length, left: goneIds.length };
  });
}

export type EmsMember = typeof emsMembers.$inferSelect & { roleIds: string[] };

/** Участник по Discord ID с ролями; ушедший — с leftAt и без ролей; не было на сервере — null. */
export async function getEmsMember(db: Db, discordId: string): Promise<EmsMember | null> {
  const [row] = await db.select().from(emsMembers).where(eq(emsMembers.discordId, discordId)).limit(1);
  if (!row) return null;
  const roles = await db
    .select({ roleId: emsMemberRoles.roleId })
    .from(emsMemberRoles)
    .where(eq(emsMemberRoles.discordId, discordId));
  return { ...row, roleIds: roles.map((r) => r.roleId) };
}

/** Участники на сервере, чей ник не по формату `ОТДЕЛ | Имя Фамилия | Static`. */
export async function listEmsNickIssues(db: Db) {
  return db
    .select()
    .from(emsMembers)
    .where(and(isNull(emsMembers.leftAt), ne(emsMembers.nickIssues, "")))
    .orderBy(asc(emsMembers.serverNick), asc(emsMembers.username));
}

/** Сколько участников на сервере: для админки. */
export async function countEmsMembers(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(emsMembers)
    .where(isNull(emsMembers.leftAt));
  return Number(row?.n ?? 0);
}

// ---------------- Роли сервера ----------------

export interface EmsRoleSnapshot {
  roleId: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
}

const ROLE_UPDATE = {
  name: sql`values(${emsRoles.name})`,
  color: sql`values(${emsRoles.color})`,
  position: sql`values(${emsRoles.position})`,
  managed: sql`values(${emsRoles.managed})`,
  deletedAt: sql`null`,
  updatedAt: sql`values(${emsRoles.updatedAt})`,
};

const roleRow = (r: EmsRoleSnapshot, now: Date) => ({
  ...r,
  name: r.name.slice(0, 100),
  deletedAt: null,
  updatedAt: now,
});

export async function upsertEmsRole(db: Db, role: EmsRoleSnapshot, now = new Date()): Promise<void> {
  await db.insert(emsRoles).values(roleRow(role, now)).onDuplicateKeyUpdate({ set: ROLE_UPDATE });
}

export async function markEmsRoleDeleted(db: Db, roleId: string, now = new Date()): Promise<void> {
  await db
    .update(emsRoles)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(emsRoles.roleId, roleId), isNull(emsRoles.deletedAt)));
}

/** Полная сверка ролей: на сервере ровно эти роли, остальные помечаются удалёнными. */
export async function syncEmsRoles(
  db: Db,
  roles: readonly EmsRoleSnapshot[],
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    if (roles.length) {
      await tx
        .insert(emsRoles)
        .values(roles.map((r) => roleRow(r, now)))
        .onDuplicateKeyUpdate({ set: ROLE_UPDATE });
    }
    await tx
      .update(emsRoles)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        roles.length
          ? and(
              isNull(emsRoles.deletedAt),
              notInArray(
                emsRoles.roleId,
                roles.map((r) => r.roleId),
              ),
            )
          : isNull(emsRoles.deletedAt),
      );
  });
}

/** Роли сервера, кроме удалённых, сверху вниз как в Discord. */
export async function listEmsRoles(db: Db) {
  return db
    .select()
    .from(emsRoles)
    .where(isNull(emsRoles.deletedAt))
    .orderBy(sql`${emsRoles.position} desc`);
}

// ---------------- Настройки EMS ----------------

/** Ключи ems_settings. Значение — JSON; Discord ID — строками. */
export const EMS_SETTING = {
  /** Роль «сотрудник EMS»: с ней человек — сотрудник (кабинет В, отделы Г). Значение — ID роли строкой. */
  employeeRoleId: "employee_role_id",
} as const;

export type EmsSettingKey = (typeof EMS_SETTING)[keyof typeof EMS_SETTING];

export async function getEmsSetting<T>(db: Db, key: EmsSettingKey): Promise<T | null> {
  const [row] = await db.select().from(emsSettings).where(eq(emsSettings.key, key)).limit(1);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export async function setEmsSetting(
  db: Db,
  key: EmsSettingKey,
  value: unknown,
  updatedBy: string | null,
  now = new Date(),
): Promise<void> {
  const row = { key, value: JSON.stringify(value), updatedAt: now, updatedBy };
  await db
    .insert(emsSettings)
    .values(row)
    .onDuplicateKeyUpdate({
      set: {
        value: sql`values(${emsSettings.value})`,
        updatedAt: sql`values(${emsSettings.updatedAt})`,
        updatedBy: sql`values(${emsSettings.updatedBy})`,
      },
    });
}

export async function deleteEmsSetting(db: Db, key: EmsSettingKey): Promise<void> {
  await db.delete(emsSettings).where(eq(emsSettings.key, key));
}
