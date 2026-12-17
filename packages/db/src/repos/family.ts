/**
 * Семья на сайте (этап 13): кэш сервера семьи, который ведёт бот семьи (family_members, family_member_roles,
 * family_roles, family_channels), и задания сайта боту семьи (family_bot_jobs). Сайт по кэшу решает, кто
 * в семье и в руководстве; в Discord сам не ходит.
 */
import { type FamilyBotJob, parseFamilyBotJob } from "@shelby/core/site";
import { and, asc, eq, inArray, isNull, like, notInArray, notLike, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  familyBotJobs,
  familyChannels,
  familyMemberRoles,
  familyMembers,
  familyPanels,
  familyRoles,
} from "../schema";
import { deleteSetting, getSetting, setSetting, toId } from "./settings";

const CHUNK = 500;
const chunks = <T>(items: readonly T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

// ---------------- Участники ----------------

/** Участник сервера семьи, как его видит бот. */
export interface FamilyMemberSnapshot {
  discordId: string;
  username: string;
  globalName: string | null;
  serverNick: string | null;
  avatarUrl: string | null;
  joinedAt: Date | null;
  roleIds: readonly string[];
}

const memberRow = (m: FamilyMemberSnapshot, now: Date) => ({
  discordId: m.discordId,
  username: m.username.slice(0, 64),
  globalName: m.globalName?.slice(0, 64) ?? null,
  serverNick: m.serverNick?.slice(0, 64) ?? null,
  avatarUrl: m.avatarUrl?.slice(0, 255) ?? null,
  joinedAt: m.joinedAt,
  leftAt: null,
  updatedAt: now,
});

const MEMBER_UPDATE = {
  username: sql`values(${familyMembers.username})`,
  globalName: sql`values(${familyMembers.globalName})`,
  serverNick: sql`values(${familyMembers.serverNick})`,
  avatarUrl: sql`values(${familyMembers.avatarUrl})`,
  joinedAt: sql`values(${familyMembers.joinedAt})`,
  leftAt: sql`values(${familyMembers.leftAt})`,
  updatedAt: sql`values(${familyMembers.updatedAt})`,
};

async function writeMembers(tx: Db, members: readonly FamilyMemberSnapshot[], now: Date): Promise<void> {
  for (const part of chunks(members)) {
    const ids = part.map((m) => m.discordId);
    await tx
      .insert(familyMembers)
      .values(part.map((m) => memberRow(m, now)))
      .onDuplicateKeyUpdate({ set: MEMBER_UPDATE });
    await tx.delete(familyMemberRoles).where(inArray(familyMemberRoles.discordId, ids));
    const roles = part.flatMap((m) =>
      [...new Set(m.roleIds)].map((roleId) => ({ discordId: m.discordId, roleId })),
    );
    for (const r of chunks(roles, 1000)) await tx.insert(familyMemberRoles).values(r);
  }
}

/** Участник зашёл или изменился: запись и роли целиком. */
export async function upsertFamilyMember(
  db: Db,
  member: FamilyMemberSnapshot,
  now = new Date(),
): Promise<void> {
  await db.transaction((tx) => writeMembers(tx, [member], now));
}

/** Участник ушёл: помечаем, роли снимаем, запись оставляем. */
export async function markFamilyMemberLeft(db: Db, discordId: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(familyMembers)
      .set({ leftAt: now, updatedAt: now })
      .where(and(eq(familyMembers.discordId, discordId), isNull(familyMembers.leftAt)));
    await tx.delete(familyMemberRoles).where(eq(familyMemberRoles.discordId, discordId));
  });
}

/** Полная сверка: на сервере ровно эти участники, остальные помечаются ушедшими. */
export async function syncFamilyMembers(
  db: Db,
  members: readonly FamilyMemberSnapshot[],
  now = new Date(),
): Promise<{ written: number; left: number }> {
  return db.transaction(async (tx) => {
    await writeMembers(tx, members, now);
    const present = members.map((m) => m.discordId);
    const gone = (
      await tx
        .select({ discordId: familyMembers.discordId })
        .from(familyMembers)
        .where(
          present.length
            ? and(isNull(familyMembers.leftAt), notInArray(familyMembers.discordId, present))
            : isNull(familyMembers.leftAt),
        )
    ).map((g) => g.discordId);
    for (const part of chunks(gone)) {
      await tx
        .update(familyMembers)
        .set({ leftAt: now, updatedAt: now })
        .where(inArray(familyMembers.discordId, part));
      await tx.delete(familyMemberRoles).where(inArray(familyMemberRoles.discordId, part));
    }
    return { written: members.length, left: gone.length };
  });
}

export type FamilyMember = typeof familyMembers.$inferSelect & { roleIds: string[] };

/** Участник по Discord ID с ролями; ушедший — с leftAt и без ролей; не было на сервере — null. */
export async function getFamilyMember(db: Db, discordId: string): Promise<FamilyMember | null> {
  const [row] = await db.select().from(familyMembers).where(eq(familyMembers.discordId, discordId)).limit(1);
  if (!row) return null;
  const roles = await db
    .select({ roleId: familyMemberRoles.roleId })
    .from(familyMemberRoles)
    .where(eq(familyMemberRoles.discordId, discordId));
  return { ...row, roleIds: roles.map((r) => r.roleId) };
}

/** Кто сейчас на сервере семьи, с ролями: состав на странице семьи и выбор человека в настройках. */
export async function listFamilyMembersWithRoles(db: Db): Promise<
  {
    discordId: string;
    name: string;
    username: string;
    avatarUrl: string | null;
    roleIds: string[];
  }[]
> {
  const rows = await db
    .select()
    .from(familyMembers)
    .where(isNull(familyMembers.leftAt))
    .orderBy(asc(familyMembers.serverNick), asc(familyMembers.username));
  const roles = await db
    .select({ discordId: familyMemberRoles.discordId, roleId: familyMemberRoles.roleId })
    .from(familyMemberRoles);
  const byMember = new Map<string, string[]>();
  for (const r of roles) byMember.set(r.discordId, [...(byMember.get(r.discordId) ?? []), r.roleId]);
  return rows.map((r) => ({
    discordId: r.discordId,
    name: r.serverNick ?? r.globalName ?? r.username,
    username: r.username,
    avatarUrl: r.avatarUrl,
    roleIds: byMember.get(r.discordId) ?? [],
  }));
}

/** Когда бот семьи последний раз писал кэш участников: на сайте — «данные на …». */
export async function lastFamilyMemberUpdate(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`max(${familyMembers.updatedAt})` })
    .from(familyMembers);
  const at = row?.at;
  return at ? new Date(at) : null;
}

// ---------------- Роли и каналы ----------------

export interface FamilyRoleSnapshot {
  roleId: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
  /** Бот может выдать: не managed и ниже его высшей роли. */
  assignable: boolean;
}

const roleRow = (r: FamilyRoleSnapshot, now: Date) => ({
  roleId: r.roleId,
  name: r.name.slice(0, 100),
  color: r.color,
  position: r.position,
  managed: r.managed,
  assignable: r.assignable,
  deletedAt: null,
  updatedAt: now,
});

const ROLE_UPDATE = {
  name: sql`values(${familyRoles.name})`,
  color: sql`values(${familyRoles.color})`,
  position: sql`values(${familyRoles.position})`,
  managed: sql`values(${familyRoles.managed})`,
  assignable: sql`values(${familyRoles.assignable})`,
  deletedAt: sql`values(${familyRoles.deletedAt})`,
  updatedAt: sql`values(${familyRoles.updatedAt})`,
};

/**
 * Полная сверка ролей: на сервере ровно эти роли, остальные помечаются удалёнными. Позиции и «бот может
 * выдать» меняются у многих ролей сразу (переставили роль бота), поэтому и после правки роли — сверка всех.
 */
export async function syncFamilyRoles(db: Db, roles: readonly FamilyRoleSnapshot[], now = new Date()) {
  await db.transaction(async (tx) => {
    if (roles.length) {
      await tx
        .insert(familyRoles)
        .values(roles.map((r) => roleRow(r, now)))
        .onDuplicateKeyUpdate({ set: ROLE_UPDATE });
    }
    await tx
      .update(familyRoles)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        roles.length
          ? and(
              isNull(familyRoles.deletedAt),
              notInArray(
                familyRoles.roleId,
                roles.map((r) => r.roleId),
              ),
            )
          : isNull(familyRoles.deletedAt),
      );
  });
}

/** Роли сервера семьи, кроме удалённых, сверху вниз как в Discord. */
export async function listFamilyRoles(db: Db) {
  return db
    .select()
    .from(familyRoles)
    .where(isNull(familyRoles.deletedAt))
    .orderBy(sql`${familyRoles.position} desc`);
}

export interface FamilyChannelSnapshot {
  channelId: string;
  name: string;
  type: number;
  position: number;
  parentName: string | null;
}

const channelRow = (c: FamilyChannelSnapshot, now: Date) => ({
  channelId: c.channelId,
  name: c.name.slice(0, 100),
  type: c.type,
  position: c.position,
  parentName: c.parentName?.slice(0, 100) ?? null,
  deletedAt: null,
  updatedAt: now,
});

const CHANNEL_UPDATE = {
  name: sql`values(${familyChannels.name})`,
  type: sql`values(${familyChannels.type})`,
  position: sql`values(${familyChannels.position})`,
  parentName: sql`values(${familyChannels.parentName})`,
  deletedAt: sql`values(${familyChannels.deletedAt})`,
  updatedAt: sql`values(${familyChannels.updatedAt})`,
};

export async function upsertFamilyChannel(db: Db, channel: FamilyChannelSnapshot, now = new Date()) {
  await db
    .insert(familyChannels)
    .values(channelRow(channel, now))
    .onDuplicateKeyUpdate({ set: CHANNEL_UPDATE });
}

export async function markFamilyChannelDeleted(db: Db, channelId: string, now = new Date()) {
  await db
    .update(familyChannels)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(familyChannels.channelId, channelId), isNull(familyChannels.deletedAt)));
}

/** Полная сверка каналов: на сервере ровно эти каналы. */
export async function syncFamilyChannels(
  db: Db,
  channels: readonly FamilyChannelSnapshot[],
  now = new Date(),
) {
  await db.transaction(async (tx) => {
    for (const part of chunks(channels)) {
      await tx
        .insert(familyChannels)
        .values(part.map((c) => channelRow(c, now)))
        .onDuplicateKeyUpdate({ set: CHANNEL_UPDATE });
    }
    await tx
      .update(familyChannels)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        channels.length
          ? and(
              isNull(familyChannels.deletedAt),
              notInArray(
                familyChannels.channelId,
                channels.map((c) => c.channelId),
              ),
            )
          : isNull(familyChannels.deletedAt),
      );
  });
}

/** Каналы сервера семьи, кроме удалённых: по категории и позиции. */
export async function listFamilyChannels(db: Db) {
  return db
    .select()
    .from(familyChannels)
    .where(isNull(familyChannels.deletedAt))
    .orderBy(asc(familyChannels.parentName), asc(familyChannels.position), asc(familyChannels.name));
}

// ---------------- Настройки бота с сайта ----------------

/** Изменение одной настройки: значение (null — удалить) и ключи, которые удалить, если значение сменилось. */
export interface FamilySettingWrite {
  key: string;
  value: unknown;
  resets?: readonly string[];
}

const sameValue = (a: unknown, b: unknown) => {
  const x = toId(a);
  return x !== null && x === toId(b);
};

/**
 * Записать настройки бота семьи с сайта (те же ключи `settings`, формат Python) и поставить боту задание:
 * лог и действия после правки. Всё в одной транзакции.
 */
export async function saveFamilySettings(
  db: Db,
  actorId: string,
  writes: readonly FamilySettingWrite[],
  job: FamilyBotJob,
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const w of writes) {
      if (w.resets?.length && !sameValue(await getSetting(tx, w.key), w.value)) {
        for (const key of w.resets) await deleteSetting(tx, key);
      }
      if (w.value === null || w.value === undefined) await deleteSetting(tx, w.key);
      else await setSetting(tx, w.key, w.value, actorId);
    }
    await tx.insert(familyBotJobs).values({
      kind: "settings",
      payload: JSON.stringify(job),
      actorId,
      createdAt: now,
    });
  });
}

/** Задание боту без правки настроек: лог действий с сайта и действия после них. */
export async function enqueueFamilyBotJob(
  db: Db,
  actorId: string,
  job: FamilyBotJob,
  now = new Date(),
): Promise<void> {
  if (
    !job.changes.length &&
    !job.effects.length &&
    !job.logs?.length &&
    !job.contracts?.length &&
    !job.points?.length &&
    !job.games?.length &&
    !job.maintenance?.length
  )
    return;
  await db
    .insert(familyBotJobs)
    .values({ kind: "settings", payload: JSON.stringify(job), actorId, createdAt: now });
}

export interface FamilyBotJobRow {
  id: number;
  kind: string;
  actorId: string | null;
  job: FamilyBotJob;
  /** payload как есть: у заданий не `settings` (панели) — свой формат. */
  raw: unknown;
  attempts: number;
}

/** Задания, которые ещё не выполнены, по порядку. Бот семьи один: блокировки не нужны. */
export async function pendingFamilyBotJobs(db: Db, limit = 20): Promise<FamilyBotJobRow[]> {
  const rows = await db
    .select()
    .from(familyBotJobs)
    .where(eq(familyBotJobs.status, "pending"))
    .orderBy(asc(familyBotJobs.id))
    .limit(limit);
  return rows.map((r) => {
    let raw: unknown;
    try {
      raw = JSON.parse(r.payload);
    } catch {
      raw = null;
    }
    return {
      id: r.id,
      kind: r.kind,
      actorId: r.actorId,
      job: parseFamilyBotJob(raw),
      raw,
      attempts: r.attempts,
    };
  });
}

/** Сколько попыток у задания, прежде чем оно станет failed. */
export const FAMILY_JOB_ATTEMPTS = 3;

/** Задание выполнено или не получилось (error): после FAMILY_JOB_ATTEMPTS неудач — failed. */
export async function finishFamilyBotJob(
  db: Db,
  row: Pick<FamilyBotJobRow, "id" | "attempts">,
  error: string | null = null,
  now = new Date(),
  result: string | null = null,
): Promise<void> {
  const attempts = row.attempts + 1;
  const status = error === null ? "done" : attempts >= FAMILY_JOB_ATTEMPTS ? "failed" : "pending";
  await db
    .update(familyBotJobs)
    .set({
      status,
      attempts,
      lastError: error?.slice(0, 500) ?? null,
      ...(result === null ? {} : { result: result.slice(0, 60000) }),
      doneAt: status === "pending" ? null : now,
    })
    .where(eq(familyBotJobs.id, row.id));
}

/** Последние задания боту: на странице настроек — выполнил ли бот правки. */
export async function recentFamilyBotJobs(db: Db, limit = 10) {
  return db
    .select()
    .from(familyBotJobs)
    .orderBy(sql`${familyBotJobs.id} desc`)
    .limit(limit);
}

/** Последние задания обслуживания (вкладка «Обслуживание»). */
export async function recentMaintenanceJobs(db: Db, limit = 5) {
  return db
    .select()
    .from(familyBotJobs)
    .where(and(eq(familyBotJobs.kind, "settings"), like(familyBotJobs.payload, '%"maintenance":%')))
    .orderBy(sql`${familyBotJobs.id} desc`)
    .limit(limit);
}

/** Последние задания с анонсами игр (сайт показывает отчёт бота). */
export async function recentGameJobs(db: Db, limit = 5) {
  return (
    db
      .select()
      .from(familyBotJobs)
      // Запись на игру с сайта (`refresh`) — служебное задание, в отчёте вкладки не нужно.
      .where(
        and(
          eq(familyBotJobs.kind, "settings"),
          like(familyBotJobs.payload, '%"games":%'),
          notLike(familyBotJobs.payload, '%"op":"refresh"%'),
        ),
      )
      .orderBy(sql`${familyBotJobs.id} desc`)
      .limit(limit)
  );
}

// ---------- Панели Discord (вкладка «Панели Discord») ----------

/** Задание боту по панелям (PanelJob из @shelby/core/site). Возвращает его ID: сайт ждёт отчёт. */
export async function enqueuePanelJob(db: Db, actorId: string, job: object, now = new Date()) {
  const [res] = await db
    .insert(familyBotJobs)
    .values({ kind: "panels", payload: JSON.stringify(job), actorId, createdAt: now });
  return Number(res.insertId);
}

/** Последние задания по панелям: состояние и отчёт бота. */
export async function recentPanelJobs(db: Db, limit = 5) {
  return db
    .select()
    .from(familyBotJobs)
    .where(eq(familyBotJobs.kind, "panels"))
    .orderBy(sql`${familyBotJobs.id} desc`)
    .limit(limit);
}

export interface FamilyPanelRow {
  kind: string;
  channelId: string | null;
  messageId: string | null;
  url: string | null;
  state: string;
  detail: string | null;
  preview: string | null;
}

/** Бот переписывает реестр панелей целиком. */
export async function replaceFamilyPanels(db: Db, rows: readonly FamilyPanelRow[], now = new Date()) {
  await db.transaction(async (tx) => {
    await tx.delete(familyPanels);
    if (rows.length) {
      await tx.insert(familyPanels).values(
        rows.map((r) => ({
          kind: r.kind,
          channelId: r.channelId,
          messageId: r.messageId,
          url: r.url,
          state: r.state,
          detail: r.detail?.slice(0, 500) ?? null,
          preview: r.preview,
          checkedAt: now,
        })),
      );
    }
  });
}

export async function listFamilyPanels(db: Db) {
  return db.select().from(familyPanels).orderBy(asc(familyPanels.id));
}
