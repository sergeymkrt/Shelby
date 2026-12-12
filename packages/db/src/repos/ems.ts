/**
 * EMS: кэш участников и ролей Discord-сервера EMS (пишет бот EMS) и настройки EMS (пишет сайт).
 * Сайт читает отсюда, кто человек на сервере EMS; в Discord сам не ходит.
 */
import {
  type EmsDepartment,
  type EmsGrant,
  type EmsRoleMapping,
  type EmsSiteRole,
  EMS_SITE_ROLE_INFO,
  isEmsDepartment,
  isEmsObject,
  isEmsPermission,
  isEmsSiteRole,
  parseEmsNick,
} from "@shelby/core/site";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, notInArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  emsAuditLog,
  emsGrants,
  emsMemberRoles,
  emsChannels,
  emsMembers,
  emsRoleMap,
  emsRoles,
  emsSettings,
} from "../schema";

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

/** Какие роли участник получил и потерял: для журнала Ж6. */
export interface EmsRoleChange {
  discordId: string;
  added: string[];
  removed: string[];
}

async function rolesOf(tx: Db, ids: readonly string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!ids.length) return out;
  const rows = await tx
    .select({ discordId: emsMemberRoles.discordId, roleId: emsMemberRoles.roleId })
    .from(emsMemberRoles)
    .where(inArray(emsMemberRoles.discordId, [...ids]));
  for (const r of rows) {
    const set = out.get(r.discordId) ?? new Set<string>();
    set.add(r.roleId);
    out.set(r.discordId, set);
  }
  return out;
}

async function writeMembers(
  tx: Db,
  members: readonly EmsMemberSnapshot[],
  now: Date,
): Promise<EmsRoleChange[]> {
  const changes: EmsRoleChange[] = [];
  for (const part of chunks(members)) {
    const ids = part.map((m) => m.discordId);
    const before = await rolesOf(tx, ids);
    // Изменения — только у тех, кто уже был на сервере: первая сверка пустого кэша журнал не засоряет.
    const known = new Set(
      (
        await tx
          .select({ discordId: emsMembers.discordId })
          .from(emsMembers)
          .where(and(inArray(emsMembers.discordId, ids), isNull(emsMembers.leftAt)))
      ).map((r) => r.discordId),
    );
    for (const m of part) {
      if (!known.has(m.discordId)) continue;
      const prev = before.get(m.discordId) ?? new Set<string>();
      const next = new Set(m.roleIds);
      const added = [...next].filter((r) => !prev.has(r));
      const removed = [...prev].filter((r) => !next.has(r));
      if (added.length || removed.length) changes.push({ discordId: m.discordId, added, removed });
    }
    await tx
      .insert(emsMembers)
      .values(part.map((m) => memberRow(m, now)))
      .onDuplicateKeyUpdate({ set: MEMBER_UPDATE });
    await tx.delete(emsMemberRoles).where(inArray(emsMemberRoles.discordId, ids));
    const roles = part.flatMap((m) =>
      [...new Set(m.roleIds)].map((roleId) => ({ discordId: m.discordId, roleId })),
    );
    for (const r of chunks(roles, 1000)) await tx.insert(emsMemberRoles).values(r);
  }
  return changes;
}

/** Участник зашёл или изменился (ник, роли, аватар): запись и роли целиком. */
export async function upsertEmsMember(
  db: Db,
  member: EmsMemberSnapshot,
  now = new Date(),
): Promise<EmsRoleChange | null> {
  const changes = await db.transaction((tx) => writeMembers(tx, [member], now));
  return changes[0] ?? null;
}

/**
 * Снять личные точечные разрешения ушедших с сервера (всех или одного), с записью в журнал: вернётся —
 * выдать заново. Запреты остаются, чтобы их нельзя было сбросить выходом с сервера.
 */
async function dropLeftMemberGrants(db: Db, now: Date, discordId?: string): Promise<void> {
  const rows = (
    await db
      .select({ grant: emsGrants })
      .from(emsGrants)
      .innerJoin(emsMembers, eq(emsMembers.discordId, emsGrants.subjectId))
      .where(
        and(
          eq(emsGrants.subject, "user"),
          eq(emsGrants.effect, "allow"),
          isNotNull(emsMembers.leftAt),
          discordId ? eq(emsMembers.discordId, discordId) : undefined,
        ),
      )
  ).map((r) => r.grant);
  if (!rows.length) return;
  const names = await getEmsMemberNames(
    db,
    rows.map((g) => g.subjectId),
  );
  for (const part of chunks(rows.map((g) => g.id)))
    await db.delete(emsGrants).where(inArray(emsGrants.id, part));
  await writeEmsAudit(
    db,
    rows.map((g) => ({
      actorId: null,
      action: "grant.remove",
      objectType: "grant",
      objectId: String(g.id),
      oldValue: { ...g, createdAt: undefined },
      summary: `Снято точечное право ${names.get(g.subjectId) ?? g.subjectId}: ушёл с сервера EMS`,
    })),
    now,
  );
}

/** Участник ушёл с сервера: помечаем, роли и личные точечные разрешения снимаем, запись оставляем. */
export async function markEmsMemberLeft(
  db: Db,
  discordId: string,
  now = new Date(),
): Promise<EmsRoleChange | null> {
  return db.transaction(async (tx) => {
    const removed = [...((await rolesOf(tx, [discordId])).get(discordId) ?? [])];
    await tx
      .update(emsMembers)
      .set({ leftAt: now, updatedAt: now })
      .where(and(eq(emsMembers.discordId, discordId), isNull(emsMembers.leftAt)));
    await tx.delete(emsMemberRoles).where(eq(emsMemberRoles.discordId, discordId));
    await dropLeftMemberGrants(tx, now, discordId);
    return removed.length ? { discordId, added: [], removed } : null;
  });
}

/**
 * Полная сверка: на сервере ровно эти участники. Остальные, кто числился на сервере, помечаются ушедшими.
 * Возвращает, сколько записано и помечено ушедшими, и чьи роли изменились (в том числе у ушедших).
 */
export async function syncEmsMembers(
  db: Db,
  members: readonly EmsMemberSnapshot[],
  now = new Date(),
): Promise<{ written: number; left: number; changes: EmsRoleChange[] }> {
  return db.transaction(async (tx) => {
    const changes = await writeMembers(tx, members, now);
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
    const goneRoles = await rolesOf(tx, goneIds);
    for (const [discordId, roles] of goneRoles) changes.push({ discordId, added: [], removed: [...roles] });
    for (const part of chunks(goneIds)) {
      await tx
        .update(emsMembers)
        .set({ leftAt: now, updatedAt: now })
        .where(inArray(emsMembers.discordId, part));
      await tx.delete(emsMemberRoles).where(inArray(emsMemberRoles.discordId, part));
    }
    await dropLeftMemberGrants(tx, now);
    return { written: members.length, left: goneIds.length, changes };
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

/** Участники по Discord ID, кто сейчас на сервере, без ролей: имена, аватары, Static для списков. */
export async function getEmsMembersByIds(db: Db, ids: readonly string[]) {
  if (!ids.length) return [];
  return db
    .select()
    .from(emsMembers)
    .where(and(inArray(emsMembers.discordId, [...ids]), isNull(emsMembers.leftAt)));
}

/** Участники на сервере с ролями: для проверки ролей всех сразу (два отдела, Ж2). */
export async function listEmsMembersWithRoles(
  db: Db,
): Promise<{ discordId: string; name: string; username: string; roleIds: string[] }[]> {
  const rows = await db
    .select({
      discordId: emsMembers.discordId,
      nick: emsMembers.serverNick,
      globalName: emsMembers.globalName,
      username: emsMembers.username,
    })
    .from(emsMembers)
    .where(isNull(emsMembers.leftAt))
    .orderBy(asc(emsMembers.serverNick), asc(emsMembers.username));
  const roles = await db
    .select({ discordId: emsMemberRoles.discordId, roleId: emsMemberRoles.roleId })
    .from(emsMemberRoles);
  const byMember = new Map<string, string[]>();
  for (const r of roles) byMember.set(r.discordId, [...(byMember.get(r.discordId) ?? []), r.roleId]);
  return rows.map((r) => ({
    discordId: r.discordId,
    name: r.nick ?? r.globalName ?? r.username,
    username: r.username,
    roleIds: byMember.get(r.discordId) ?? [],
  }));
}

/** Имена по Discord ID (ник на сервере EMS, иначе имя Discord): для журнала. Нет в кэше — нет в ответе. */
export async function getEmsMemberNames(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const part of chunks([...new Set(ids)])) {
    if (!part.length) continue;
    const rows = await db
      .select({
        discordId: emsMembers.discordId,
        nick: emsMembers.serverNick,
        globalName: emsMembers.globalName,
        username: emsMembers.username,
      })
      .from(emsMembers)
      .where(inArray(emsMembers.discordId, part));
    for (const r of rows) out.set(r.discordId, r.nick ?? r.globalName ?? r.username);
  }
  return out;
}

/** Названия ролей и каналов сервера по ID: для упоминаний в тексте. Удалённых нет в ответе. */
export async function getEmsMentionNames(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const [roles, channels] = await Promise.all([
    db
      .select({ id: emsRoles.roleId, name: emsRoles.name })
      .from(emsRoles)
      .where(and(inArray(emsRoles.roleId, [...ids]), isNull(emsRoles.deletedAt))),
    db
      .select({ id: emsChannels.channelId, name: emsChannels.name })
      .from(emsChannels)
      .where(and(inArray(emsChannels.channelId, [...ids]), isNull(emsChannels.deletedAt))),
  ]);
  return new Map([...roles, ...channels].map((x) => [x.id, x.name]));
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

/**
 * Роли, которых сайт ещё не знает (увидел у вошедшего человека): заводятся с названием-заглушкой, техадминистратор
 * переименует их в /admin/roles. Бота на сервере EMS нет, названий ролей сайт сам не узнаёт.
 */
export async function addUnknownEmsRoles(
  db: Db,
  roleIds: readonly string[],
  now = new Date(),
): Promise<void> {
  const ids = [...new Set(roleIds)];
  if (!ids.length) return;
  await db
    .insert(emsRoles)
    .ignore()
    .values(
      ids.map((roleId) => ({
        roleId,
        name: `Роль ${roleId}`,
        color: 0,
        position: 0,
        managed: false,
        updatedAt: now,
      })),
    );
}

/** Роль, которую техадминистратор завёл или переименовал руками: ID и название. */
export async function saveEmsRole(
  db: Db,
  role: { roleId: string; name: string; color?: number },
  now = new Date(),
): Promise<void> {
  await db
    .insert(emsRoles)
    .values({
      roleId: role.roleId,
      name: role.name.slice(0, 100),
      color: role.color ?? 0,
      position: 0,
      managed: false,
      updatedAt: now,
    })
    .onDuplicateKeyUpdate({
      set: { name: role.name.slice(0, 100), color: role.color ?? 0, deletedAt: null, updatedAt: now },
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

/** Ключ ems_settings. Значение — JSON; Discord ID — строками. Ключей пока нет: роль сотрудника — в ems_role_map. */
export type EmsSettingKey = string;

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

// ---------------- Журнал действий (Ж6) ----------------

export interface EmsAuditEntry {
  /** Кто сделал; null — бот EMS или система. */
  actorId: string | null;
  action: string;
  objectType: string;
  objectId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  /** Строка для человека: «Роль «High Staff» → HighStaff». */
  summary: string;
}

const json = (v: unknown) => (v === undefined ? null : JSON.stringify(v));

export async function writeEmsAudit(
  db: Db,
  entries: EmsAuditEntry | readonly EmsAuditEntry[],
  now = new Date(),
) {
  const list = Array.isArray(entries) ? entries : [entries as EmsAuditEntry];
  for (const part of chunks(list)) {
    if (!part.length) continue;
    await db.insert(emsAuditLog).values(
      part.map((e) => ({
        at: now,
        actorId: e.actorId,
        action: e.action.slice(0, 64),
        objectType: e.objectType.slice(0, 32),
        objectId: e.objectId?.slice(0, 64) ?? null,
        oldValue: json(e.oldValue),
        newValue: json(e.newValue),
        summary: e.summary.slice(0, 500),
      })),
    );
  }
}

export type EmsAuditRow = typeof emsAuditLog.$inferSelect;

/** Журнал от новых к старым: фильтр по типам объектов, страница — записи с id меньше `before`. */
export async function listEmsAudit(
  db: Db,
  opts: { objectTypes?: readonly string[]; actorId?: string; before?: number; limit?: number } = {},
): Promise<EmsAuditRow[]> {
  const where = and(
    opts.objectTypes?.length ? inArray(emsAuditLog.objectType, [...opts.objectTypes]) : undefined,
    opts.actorId ? eq(emsAuditLog.actorId, opts.actorId) : undefined,
    opts.before ? lt(emsAuditLog.id, opts.before) : undefined,
  );
  return db
    .select()
    .from(emsAuditLog)
    .where(where)
    .orderBy(desc(emsAuditLog.id))
    .limit(opts.limit ?? 50);
}

// ---------------- Роли сайта (Ж2) ----------------

export interface EmsRoleMapRow extends EmsRoleMapping {
  id: number;
  createdAt: Date;
  createdBy: string | null;
}

/** Сопоставление ролей; строки с неизвестной ролью сайта (после правки каталога) пропускаются. */
export async function listEmsRoleMap(db: Db): Promise<EmsRoleMapRow[]> {
  const rows = await db.select().from(emsRoleMap).orderBy(asc(emsRoleMap.id));
  return rows.flatMap((r) =>
    isEmsSiteRole(r.siteRole)
      ? [
          {
            id: r.id,
            discordRoleId: r.discordRoleId,
            siteRole: r.siteRole,
            department: isEmsDepartment(r.department) ? r.department : null,
            createdAt: r.createdAt,
            createdBy: r.createdBy,
          },
        ]
      : [],
  );
}

const mappingText = (m: { siteRole: EmsSiteRole; department: EmsDepartment | null }) =>
  EMS_SITE_ROLE_INFO[m.siteRole].title + (m.department ? ` ${m.department}` : "");

/** Добавить строку сопоставления с записью в журнал. false — такая строка уже есть. */
export async function addEmsRoleMapping(
  db: Db,
  m: EmsRoleMapping & { roleName: string },
  by: string | null,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsRoleMap)
      .ignore()
      .values({
        discordRoleId: m.discordRoleId,
        siteRole: m.siteRole,
        department: m.department ?? "",
        createdAt: now,
        createdBy: by,
      });
    if (!res.affectedRows) return false;
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "role_map.add",
        objectType: "role_map",
        objectId: String(res.insertId),
        newValue: { discordRoleId: m.discordRoleId, siteRole: m.siteRole, department: m.department },
        summary: `Роль Discord «${m.roleName}» → ${mappingText(m)}`,
      },
      now,
    );
    return true;
  });
}

/** Удалить строку сопоставления с записью в журнал. false — строки уже нет. */
export async function removeEmsRoleMapping(
  db: Db,
  id: number,
  roleName: string,
  by: string | null,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(emsRoleMap).where(eq(emsRoleMap.id, id)).limit(1);
    if (!row) return false;
    await tx.delete(emsRoleMap).where(eq(emsRoleMap.id, id));
    const department = isEmsDepartment(row.department) ? row.department : null;
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "role_map.remove",
        objectType: "role_map",
        objectId: String(id),
        oldValue: { discordRoleId: row.discordRoleId, siteRole: row.siteRole, department },
        summary: isEmsSiteRole(row.siteRole)
          ? `Роль Discord «${roleName}» больше не ${mappingText({ siteRole: row.siteRole, department })}`
          : `Роль Discord «${roleName}»: снята роль сайта ${row.siteRole}`,
      },
      now,
    );
    return true;
  });
}

/**
 * Убрать роль сервера из списка (№137): она помечается удалённой, её строки «роль сайта» и точечные права роли
 * снимаются. Если сайт снова увидит её у человека, она не вернётся сама — только если завести её руками.
 */
export async function deleteEmsRole(
  db: Db,
  roleId: string,
  by: string | null,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [role] = await tx
      .select()
      .from(emsRoles)
      .where(and(eq(emsRoles.roleId, roleId), isNull(emsRoles.deletedAt)))
      .limit(1);
    if (!role) return false;
    await tx.update(emsRoles).set({ deletedAt: now, updatedAt: now }).where(eq(emsRoles.roleId, roleId));
    const [maps] = await tx.delete(emsRoleMap).where(eq(emsRoleMap.discordRoleId, roleId));
    const [grants] = await tx
      .delete(emsGrants)
      .where(and(eq(emsGrants.subject, "role"), eq(emsGrants.subjectId, roleId)));
    const removed = [
      maps.affectedRows ? `строк ролей сайта: ${maps.affectedRows}` : "",
      grants.affectedRows ? `точечных прав: ${grants.affectedRows}` : "",
    ].filter(Boolean);
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "role.remove",
        objectType: "role_map",
        objectId: roleId,
        oldValue: role.name,
        summary: `Роль Discord «${role.name}» удалена${removed.length ? ` (снято ${removed.join(", ")})` : ""}`,
      },
      now,
    );
    return true;
  });
}

// ---------------- Точечные права (Ж2) ----------------

export interface EmsGrantRow extends EmsGrant {
  id: number;
  note: string;
  createdAt: Date;
  createdBy: string | null;
}

export async function listEmsGrants(db: Db): Promise<EmsGrantRow[]> {
  const rows = await db.select().from(emsGrants).orderBy(asc(emsGrants.id));
  return rows.flatMap((r) => {
    if (
      (r.subject !== "user" && r.subject !== "role") ||
      !isEmsPermission(r.permission) ||
      !isEmsObject(r.object) ||
      (r.scope !== "own" && r.scope !== "department" && r.scope !== "all") ||
      (r.effect !== "allow" && r.effect !== "deny")
    )
      return [];
    return [
      {
        id: r.id,
        subject: r.subject,
        subjectId: r.subjectId,
        permission: r.permission,
        object: r.object,
        scope: r.scope,
        department: isEmsDepartment(r.department) ? r.department : null,
        effect: r.effect,
        note: r.note,
        createdAt: r.createdAt,
        createdBy: r.createdBy,
      },
    ];
  });
}

const grantValue = (g: EmsGrant) => ({
  subject: g.subject,
  subjectId: g.subjectId,
  permission: g.permission,
  object: g.object,
  scope: g.scope,
  department: g.department,
  effect: g.effect,
});

/** Выдать точечное право. Такое же (кому, что, где) уже есть — заменяется (разрешение ↔ запрет). */
export async function addEmsGrant(
  db: Db,
  g: EmsGrant,
  note: string,
  summary: string,
  by: string | null,
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const key = and(
      eq(emsGrants.subject, g.subject),
      eq(emsGrants.subjectId, g.subjectId),
      eq(emsGrants.permission, g.permission),
      eq(emsGrants.object, g.object),
      eq(emsGrants.scope, g.scope),
      eq(emsGrants.department, g.department ?? ""),
    );
    const [old] = await tx.select().from(emsGrants).where(key).limit(1);
    if (old) await tx.delete(emsGrants).where(eq(emsGrants.id, old.id));
    const [res] = await tx.insert(emsGrants).values({
      ...g,
      department: g.department ?? "",
      note: note.slice(0, 255),
      createdAt: now,
      createdBy: by,
    });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: old ? "grant.replace" : "grant.add",
        objectType: "grant",
        objectId: String(res.insertId),
        oldValue: old ? { ...old, createdAt: undefined } : undefined,
        newValue: { ...grantValue(g), note },
        summary,
      },
      now,
    );
  });
}

export async function removeEmsGrant(
  db: Db,
  id: number,
  summary: string,
  by: string | null,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(emsGrants).where(eq(emsGrants.id, id)).limit(1);
    if (!row) return false;
    await tx.delete(emsGrants).where(eq(emsGrants.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "grant.remove",
        objectType: "grant",
        objectId: String(id),
        oldValue: { ...row, createdAt: undefined },
        summary,
      },
      now,
    );
    return true;
  });
}

/**
 * Записать в журнал изменения ролей участников — только ролей, сопоставленных ролям сайта
 * (остальные на права не влияют). Возвращает, сколько записей добавлено.
 */
export async function auditEmsRoleChanges(
  db: Db,
  changes: readonly EmsRoleChange[],
  now = new Date(),
): Promise<number> {
  if (!changes.length) return 0;
  const map = await listEmsRoleMap(db);
  const mapped = new Set(map.map((m) => m.discordRoleId));
  const relevant = changes
    .map((c) => ({
      ...c,
      added: c.added.filter((r) => mapped.has(r)),
      removed: c.removed.filter((r) => mapped.has(r)),
    }))
    .filter((c) => c.added.length || c.removed.length);
  if (!relevant.length) return 0;

  const roles = new Map((await listEmsRoles(db)).map((r) => [r.roleId, r.name]));
  const ids = relevant.map((c) => c.discordId);
  const people = new Map<string, string>();
  for (const part of chunks(ids)) {
    const rows = await db
      .select({ discordId: emsMembers.discordId, nick: emsMembers.serverNick, username: emsMembers.username })
      .from(emsMembers)
      .where(inArray(emsMembers.discordId, part));
    for (const r of rows) people.set(r.discordId, r.nick ?? r.username);
  }
  const name = (id: string) => `«${roles.get(id) ?? id}»`;
  await writeEmsAudit(
    db,
    relevant.map((c) => ({
      actorId: null,
      action: "member.roles",
      objectType: "member",
      objectId: c.discordId,
      oldValue: c.removed.length ? { removed: c.removed } : undefined,
      newValue: c.added.length ? { added: c.added } : undefined,
      summary: `${people.get(c.discordId) ?? c.discordId}: ${[
        c.added.length ? `получил ${c.added.map(name).join(", ")}` : "",
        c.removed.length ? `потерял ${c.removed.map(name).join(", ")}` : "",
      ]
        .filter(Boolean)
        .join(", ")}`,
    })),
    now,
  );
  return relevant.length;
}
