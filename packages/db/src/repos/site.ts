/**
 * Сайт: блоки контента режима ✎ (§13), уведомления А5 и их настройки, очередь сообщений в Discord EMS.
 */
import {
  deliveryFor,
  EMS_SITE_ROLE_INFO,
  type EmsDepartment,
  hasDepartmentConflict,
  isChief,
  isNotificationGroup,
  type NotificationCategory,
  type NotificationTone,
  OUTBOX_MAX_ATTEMPTS,
  type OutboxMessage,
  outboxRetryDelayMs,
  type NotificationGroup,
  type ReminderPref,
  resolveEmsActor,
  type SiteBlock,
} from "@shelby/core/site";
import { and, asc, count, desc, eq, inArray, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  authAccount,
  authUser,
  emsDiscordPosts,
  emsOutbox,
  siteContent,
  siteNotificationPrefs,
  siteNotifications,
  siteUserPrefs,
} from "../schema";
import { type EmsRoleChange, listEmsMembersWithRoles, listEmsRoleMap, writeEmsAudit } from "./ems";

// ---------------- Контент (✎) ----------------

export interface StoredBlock {
  value: unknown;
  version: number;
}

/** Сохранённые блоки страницы: ключ → JSON и версия. Нет ключа — страница берёт текст по умолчанию. */
export async function getPageContent(db: Db, page: string): Promise<Map<string, StoredBlock>> {
  const rows = await db.select().from(siteContent).where(eq(siteContent.page, page));
  const out = new Map<string, StoredBlock>();
  for (const r of rows) {
    try {
      out.set(r.key, { value: JSON.parse(r.value), version: r.version });
    } catch {
      // Испорченный блок — как будто его нет: покажется текст по умолчанию.
    }
  }
  return out;
}

export interface BlockChange {
  key: string;
  value: SiteBlock;
  /** Версия, с которой начинали правку; 0 — блок ещё не сохраняли. */
  version: number;
}

/**
 * Сохранить пакет правок страницы одной транзакцией («Сохранить изменения»). Если кто-то успел изменить
 * тот же блок, ничего не сохраняется и возвращаются его ключи.
 */
export async function savePageContent(
  db: Db,
  page: string,
  changes: readonly BlockChange[],
  by: string | null,
  now = new Date(),
): Promise<{ ok: true; versions: Record<string, number> } | { ok: false; conflicts: string[] }> {
  return db.transaction(async (tx) => {
    const keys = changes.map((c) => c.key);
    const current = keys.length
      ? await tx
          .select()
          .from(siteContent)
          .where(and(eq(siteContent.page, page), inArray(siteContent.key, keys)))
          .for("update")
      : [];
    const byKey = new Map(current.map((r) => [r.key, r]));
    const conflicts = changes.filter((c) => (byKey.get(c.key)?.version ?? 0) !== c.version).map((c) => c.key);
    if (conflicts.length) return { ok: false as const, conflicts };

    const versions: Record<string, number> = {};
    for (const c of changes) {
      const version = c.version + 1;
      versions[c.key] = version;
      await tx
        .insert(siteContent)
        .values({ page, key: c.key, value: JSON.stringify(c.value), version, updatedAt: now, updatedBy: by })
        .onDuplicateKeyUpdate({
          set: {
            value: sql`values(${siteContent.value})`,
            version: sql`values(${siteContent.version})`,
            updatedAt: sql`values(${siteContent.updatedAt})`,
            updatedBy: sql`values(${siteContent.updatedBy})`,
          },
        });
    }
    if (changes.length) {
      await writeEmsAudit(
        tx,
        {
          actorId: by,
          action: "content.update",
          objectType: "content",
          objectId: page,
          oldValue: Object.fromEntries(
            changes.map((c) => {
              const old = byKey.get(c.key);
              return [c.key, old ? JSON.parse(old.value) : null];
            }),
          ),
          newValue: Object.fromEntries(changes.map((c) => [c.key, c.value])),
          summary: `Страница ${page}: изменено блоков — ${changes.length}`,
        },
        now,
      );
    }
    return { ok: true as const, versions };
  });
}

// ---------------- Очередь в Discord ----------------

export type OutboxKind = "dm" | "channel" | "roles";

export interface OutboxInput {
  kind: OutboxKind;
  /** Discord ID человека (dm, roles) или канала (channel). */
  target: string;
  message: OutboxMessage;
  /** Повтор с тем же ключом не ставит сообщение второй раз. */
  dedupeKey?: string | null;
  notificationId?: number | null;
}

/** Поставить сообщение в очередь. false — такое уже стоит (тот же dedupeKey). */
export async function enqueueOutbox(db: Db, input: OutboxInput, now = new Date()): Promise<boolean> {
  const [res] = await db
    .insert(emsOutbox)
    .ignore()
    .values({
      kind: input.kind,
      target: input.target,
      payload: JSON.stringify(input.message),
      status: "pending",
      attempts: 0,
      nextAttemptAt: now,
      dedupeKey: input.dedupeKey?.slice(0, 128) ?? null,
      notificationId: input.notificationId ?? null,
      createdAt: now,
    });
  return res.affectedRows > 0;
}

/**
 * Сменить роли человека на сервере EMS. Прежняя невыполненная смена этому человеку заменяется: иначе её
 * поздний повтор вернул бы старые роли.
 */
export async function enqueueRoleChange(
  db: Db,
  userId: string,
  roles: NonNullable<OutboxMessage["roles"]>,
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(emsOutbox)
      .set({ status: "replaced", lockedUntil: null })
      .where(
        and(
          eq(emsOutbox.kind, "roles"),
          eq(emsOutbox.target, userId),
          inArray(emsOutbox.status, ["pending", "sending", "failed"]),
        ),
      );
    await enqueueOutbox(
      tx,
      { kind: "roles", target: userId, message: { content: "Роли на сервере EMS", roles } },
      now,
    );
  });
}

/**
 * Смены ролей, которые ждут выдачи руками (бота на сервере EMS нет): очередь их не доставляет, сайт показывает
 * руководству, что выдать и снять. Сделано — `completeRoleChange` или сама, когда у вошедшего человека роли
 * совпали (`settleRoleChanges`).
 */
export async function listPendingRoleChanges(db: Db): Promise<OutboxRow[]> {
  return db
    .select()
    .from(emsOutbox)
    .where(and(eq(emsOutbox.kind, "roles"), eq(emsOutbox.status, "pending")))
    .orderBy(asc(emsOutbox.id));
}

/** Отметить смену ролей выполненной руками. false — уже выполнена или заменена. */
export async function completeRoleChange(db: Db, id: number, now = new Date()): Promise<boolean> {
  const [res] = await db
    .update(emsOutbox)
    .set({ status: "sent", sentAt: now, lockedUntil: null, lastError: null })
    .where(and(eq(emsOutbox.id, id), eq(emsOutbox.kind, "roles"), eq(emsOutbox.status, "pending")));
  return res.affectedRows > 0;
}

/**
 * Роли человека сверили с Discord: ждущая смена, у которой все выдаваемые роли есть, а снимаемых нет, считается
 * выполненной. Ник не проверяем: префикс — подсказка, а не условие.
 */
export async function settleRoleChanges(
  db: Db,
  userId: string,
  roleIds: readonly string[],
  now = new Date(),
): Promise<number> {
  const rows = await db
    .select({ id: emsOutbox.id, payload: emsOutbox.payload })
    .from(emsOutbox)
    .where(and(eq(emsOutbox.kind, "roles"), eq(emsOutbox.target, userId), eq(emsOutbox.status, "pending")));
  const have = new Set(roleIds);
  let done = 0;
  for (const r of rows) {
    let change: OutboxMessage["roles"];
    try {
      change = (JSON.parse(r.payload) as OutboxMessage).roles;
    } catch {
      continue;
    }
    if (!change) continue;
    if (change.add.every((id) => have.has(id)) && change.remove.every((id) => !have.has(id)))
      if (await completeRoleChange(db, r.id, now)) done += 1;
  }
  return done;
}

/** Последняя смена ролей человека: ждёт, сделана или не получилась. */
export async function lastRoleChange(db: Db, userId: string): Promise<OutboxRow | null> {
  const [row] = await db
    .select()
    .from(emsOutbox)
    .where(and(eq(emsOutbox.kind, "roles"), eq(emsOutbox.target, userId)))
    .orderBy(desc(emsOutbox.id))
    .limit(1);
  return row ?? null;
}

/** Постоянное сообщение в канале (`postKey`): где оно и какое сообщение очереди применено последним. */
export async function getDiscordPost(db: Db, postKey: string) {
  const [row] = await db.select().from(emsDiscordPosts).where(eq(emsDiscordPosts.postKey, postKey));
  return row ?? null;
}

/** Запомнить сообщение по ключу после отправки или правки. */
export async function saveDiscordPost(
  db: Db,
  post: { postKey: string; channelId: string; messageId: string; outboxId: number },
  now = new Date(),
): Promise<void> {
  await db
    .insert(emsDiscordPosts)
    .values({ ...post, updatedAt: now })
    .onDuplicateKeyUpdate({
      set: { channelId: post.channelId, messageId: post.messageId, outboxId: post.outboxId, updatedAt: now },
    });
}

export interface ClaimedOutbox {
  id: number;
  kind: OutboxKind;
  target: string;
  message: OutboxMessage;
  attempts: number;
}

/**
 * Забрать сообщения к отправке: ждущие, у которых подошло время, и зависшие в отправке (бот упал).
 * Помечаются «отправляется» на lockMs, счётчик попыток растёт: повторный забор их не возьмёт.
 */
export async function claimOutbox(
  db: Db,
  now = new Date(),
  limit = 10,
  lockMs = 60_000,
): Promise<ClaimedOutbox[]> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(emsOutbox)
      .where(
        and(
          // Смены ролей выдают руками (listPendingRoleChanges): бот EMS их не берёт.
          inArray(emsOutbox.kind, ["channel", "dm"]),
          or(
            and(eq(emsOutbox.status, "pending"), lte(emsOutbox.nextAttemptAt, now)),
            and(eq(emsOutbox.status, "sending"), lt(emsOutbox.lockedUntil, now)),
          ),
        ),
      )
      .orderBy(asc(emsOutbox.id))
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!rows.length) return [];
    await tx
      .update(emsOutbox)
      .set({
        status: "sending",
        lockedUntil: new Date(now.getTime() + lockMs),
        attempts: sql`${emsOutbox.attempts} + 1`,
      })
      .where(
        inArray(
          emsOutbox.id,
          rows.map((r) => r.id),
        ),
      );
    return rows.flatMap((r) => {
      try {
        return [
          {
            id: r.id,
            kind: r.kind as OutboxKind,
            target: r.target,
            message: JSON.parse(r.payload) as OutboxMessage,
            attempts: r.attempts + 1,
          },
        ];
      } catch {
        return [];
      }
    });
  });
}

export async function markOutboxSent(db: Db, id: number, now = new Date()): Promise<void> {
  await db
    .update(emsOutbox)
    .set({ status: "sent", sentAt: now, lockedUntil: null, lastError: null })
    .where(eq(emsOutbox.id, id));
}

/** Не доставлено: повторить позже или, если ошибка окончательная или попытки кончились, — недоставлено. */
export async function markOutboxFailed(
  db: Db,
  id: number,
  attempts: number,
  error: string,
  permanent: boolean,
  now = new Date(),
): Promise<"retry" | "failed"> {
  const final = permanent || attempts >= OUTBOX_MAX_ATTEMPTS;
  await db
    .update(emsOutbox)
    .set({
      status: final ? "failed" : "pending",
      lockedUntil: null,
      lastError: error.slice(0, 500),
      nextAttemptAt: final ? now : new Date(now.getTime() + outboxRetryDelayMs(attempts)),
    })
    // Заменённую новой сменой ролей (replaced) не воскрешаем.
    .where(and(eq(emsOutbox.id, id), eq(emsOutbox.status, "sending")));
  return final ? "failed" : "retry";
}

/** Ж5 «Повторить»: недоставленное — снова в очередь, попытки с нуля. */
export async function retryOutbox(db: Db, id: number, now = new Date()): Promise<boolean> {
  const [res] = await db
    .update(emsOutbox)
    .set({ status: "pending", attempts: 0, nextAttemptAt: now, lockedUntil: null })
    .where(and(eq(emsOutbox.id, id), eq(emsOutbox.status, "failed")));
  return res.affectedRows > 0;
}

export type OutboxRow = typeof emsOutbox.$inferSelect;

/** Сколько сообщений в каком состоянии. */
export async function outboxStats(
  db: Db,
): Promise<Record<"pending" | "sending" | "sent" | "failed", number>> {
  const rows = await db
    .select({ status: emsOutbox.status, n: count() })
    .from(emsOutbox)
    // Смены ролей выдают руками — это не доставка (listPendingRoleChanges).
    .where(ne(emsOutbox.kind, "roles"))
    .groupBy(emsOutbox.status);
  const out = { pending: 0, sending: 0, sent: 0, failed: 0 };
  for (const r of rows) if (r.status in out) out[r.status as keyof typeof out] = Number(r.n);
  return out;
}

export async function listOutbox(db: Db, statuses: readonly string[], limit = 50): Promise<OutboxRow[]> {
  return db
    .select()
    .from(emsOutbox)
    .where(and(inArray(emsOutbox.status, [...statuses]), ne(emsOutbox.kind, "roles")))
    .orderBy(desc(emsOutbox.id))
    .limit(limit);
}

// ---------------- Уведомления ----------------

export interface NotifyInput {
  recipients: readonly string[];
  category: NotificationCategory;
  /** Группа (№114): по ней человек выключает уведомление в профиле — на сайте и в Discord. */
  group: NotificationGroup;
  /** Цвет в личных сообщениях: одобрено — good, отказ или взыскание — bad. */
  tone?: NotificationTone | null;
  title: string;
  body: string;
  /** Путь сайта к объекту. */
  link?: string | null;
  /** Повтор с тем же ключом тому же человеку не создаёт дубль. */
  dedupeKey?: string | null;
}

/**
 * Уведомить на сайте с учётом настроек группы. Личных сообщений в Discord нет: бота на сервере EMS нет, а без
 * общего сервера бот писать в ЛС не может. Кто оставил группу только «в Discord», получает её на сайте.
 * Возвращает, скольким людям что-то ушло.
 */
export async function notify(db: Db, input: NotifyInput, now = new Date()): Promise<number> {
  const recipients = [...new Set(input.recipients)];
  if (!recipients.length) return 0;
  const group = input.group;
  const prefs = await getGroupPrefsFor(db, recipients, group);
  const link = input.link ?? null;
  let reached = 0;
  for (const recipientId of recipients) {
    const pref = deliveryFor(prefs.get(recipientId));
    if (!pref.site && !pref.discord) continue;
    const [res] = await db
      .insert(siteNotifications)
      .ignore()
      .values({
        recipientId,
        category: input.category,
        reminder: group,
        title: input.title.slice(0, 200),
        body: input.body,
        link,
        dedupeKey: input.dedupeKey?.slice(0, 128) ?? null,
        createdAt: now,
      });
    if (res.affectedRows) reached += 1; // Нет — уже уведомляли с этим ключом.
  }
  return reached;
}

export type NotificationRow = typeof siteNotifications.$inferSelect;

export async function listNotifications(
  db: Db,
  recipientId: string,
  opts: { category?: NotificationCategory; unread?: boolean; before?: number; limit?: number } = {},
): Promise<NotificationRow[]> {
  return db
    .select()
    .from(siteNotifications)
    .where(
      and(
        eq(siteNotifications.recipientId, recipientId),
        opts.category ? eq(siteNotifications.category, opts.category) : undefined,
        opts.unread ? isNull(siteNotifications.readAt) : undefined,
        opts.before ? lt(siteNotifications.id, opts.before) : undefined,
      ),
    )
    .orderBy(desc(siteNotifications.id))
    .limit(opts.limit ?? 50);
}

export async function countUnreadNotifications(db: Db, recipientId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(siteNotifications)
    .where(and(eq(siteNotifications.recipientId, recipientId), isNull(siteNotifications.readAt)));
  return Number(row?.n ?? 0);
}

/** Отметить прочитанным своё уведомление; вернуть его ссылку (или null, если не твоё / нет ссылки). */
export async function readNotification(
  db: Db,
  recipientId: string,
  id: number,
  now = new Date(),
): Promise<{ found: boolean; link: string | null }> {
  const [row] = await db
    .select({ link: siteNotifications.link, readAt: siteNotifications.readAt })
    .from(siteNotifications)
    .where(and(eq(siteNotifications.id, id), eq(siteNotifications.recipientId, recipientId)))
    .limit(1);
  if (!row) return { found: false, link: null };
  if (!row.readAt)
    await db.update(siteNotifications).set({ readAt: now }).where(eq(siteNotifications.id, id));
  return { found: true, link: row.link };
}

/**
 * Дело решено: уведомления «ждёт решения» о нём прочитаны у всех. Ищем по ключам дублей (`keys` — точно,
 * `prefixes` — с начала) или по ссылке; `except` — кому не гасить (автору приходят ключи с тем же началом).
 */
export async function settleNotifications(
  db: Db,
  what: { keys?: readonly string[]; prefixes?: readonly string[]; link?: string; except?: string | null },
  now = new Date(),
): Promise<number> {
  const match = or(
    what.keys?.length ? inArray(siteNotifications.dedupeKey, [...what.keys]) : undefined,
    ...(what.prefixes ?? []).map((p) => like(siteNotifications.dedupeKey, `${p}%`)),
    what.link ? eq(siteNotifications.link, what.link) : undefined,
  );
  if (!match) return 0;
  // Сначала найти, потом обновить по id: UPDATE без индекса заблокировал бы всю таблицу.
  const rows = await db
    .select({ id: siteNotifications.id })
    .from(siteNotifications)
    .where(
      and(
        isNull(siteNotifications.readAt),
        match,
        what.except ? ne(siteNotifications.recipientId, what.except) : undefined,
      ),
    );
  if (!rows.length) return 0;
  const [res] = await db
    .update(siteNotifications)
    .set({ readAt: now })
    .where(
      inArray(
        siteNotifications.id,
        rows.map((r) => r.id),
      ),
    );
  return res.affectedRows;
}

/** Страницы сайта, о которых у человека есть непрочитанные уведомления. */
export async function listUnreadLinks(db: Db, recipientId: string, limit = 200): Promise<string[]> {
  const rows = await db
    .selectDistinct({ link: siteNotifications.link })
    .from(siteNotifications)
    .where(
      and(
        eq(siteNotifications.recipientId, recipientId),
        isNull(siteNotifications.readAt),
        like(siteNotifications.link, "/%"),
      ),
    )
    .limit(limit);
  return rows.flatMap((r) => (r.link ? [r.link] : []));
}

/** Человек открыл эти страницы: его уведомления о них прочитаны. */
export async function readNotificationsByLink(
  db: Db,
  recipientId: string,
  links: readonly string[],
  now = new Date(),
): Promise<number> {
  if (!links.length) return 0;
  const [res] = await db
    .update(siteNotifications)
    .set({ readAt: now })
    .where(
      and(
        eq(siteNotifications.recipientId, recipientId),
        isNull(siteNotifications.readAt),
        inArray(siteNotifications.link, [...links]),
      ),
    );
  return res.affectedRows;
}

export async function readAllNotifications(db: Db, recipientId: string, now = new Date()): Promise<number> {
  const [res] = await db
    .update(siteNotifications)
    .set({ readAt: now })
    .where(and(eq(siteNotifications.recipientId, recipientId), isNull(siteNotifications.readAt)));
  return res.affectedRows;
}

// ---------------- Настройки групп уведомлений ----------------

async function getGroupPrefsFor(
  db: Db,
  ids: readonly string[],
  group: NotificationGroup,
): Promise<Map<string, ReminderPref>> {
  const rows = await db
    .select()
    .from(siteNotificationPrefs)
    .where(
      and(inArray(siteNotificationPrefs.discordId, [...ids]), eq(siteNotificationPrefs.reminder, group)),
    );
  return new Map(rows.map((r) => [r.discordId, { site: r.site, discord: r.discord }]));
}

/** Настройки человека по группам уведомлений; нет строки — всё включено. */
export async function getNotificationPrefs(
  db: Db,
  discordId: string,
): Promise<Map<NotificationGroup, ReminderPref>> {
  const rows = await db
    .select()
    .from(siteNotificationPrefs)
    .where(eq(siteNotificationPrefs.discordId, discordId));
  return new Map(
    rows.flatMap((r) =>
      isNotificationGroup(r.reminder) ? [[r.reminder, { site: r.site, discord: r.discord }] as const] : [],
    ),
  );
}

/** Группы, уведомления которых человеку уже приходили на сайт. */
export async function receivedNotificationGroups(db: Db, discordId: string): Promise<NotificationGroup[]> {
  const rows = await db
    .selectDistinct({ group: siteNotifications.reminder })
    .from(siteNotifications)
    .where(eq(siteNotifications.recipientId, discordId));
  return rows.map((r) => r.group).filter(isNotificationGroup);
}

export async function setNotificationPref(
  db: Db,
  discordId: string,
  group: NotificationGroup,
  pref: ReminderPref,
  now = new Date(),
): Promise<void> {
  await db
    .insert(siteNotificationPrefs)
    .values({ discordId, reminder: group, site: pref.site, discord: pref.discord, updatedAt: now })
    .onDuplicateKeyUpdate({
      set: {
        site: sql`values(${siteNotificationPrefs.site})`,
        discord: sql`values(${siteNotificationPrefs.discord})`,
        updatedAt: sql`values(${siteNotificationPrefs.updatedAt})`,
      },
    });
}

// ---------------- Предупреждение о двух отделах (§7.1) ----------------

/**
 * Участник получил роль отдела и теперь у него роли двух отделов — предупредить CD и DCD (на сайте и в
 * личные сообщения). Доступ при этом открыт к обоим отделам. Возвращает, о скольких участниках предупредили.
 */
export async function warnDepartmentConflicts(
  db: Db,
  changes: readonly EmsRoleChange[],
  now = new Date(),
): Promise<number> {
  if (!changes.some((c) => c.added.length)) return 0;
  const map = await listEmsRoleMap(db);
  const departmentRoles = new Set(map.filter((m) => m.siteRole === "department").map((m) => m.discordRoleId));
  const suspects = new Set(
    changes.filter((c) => c.added.some((r) => departmentRoles.has(r))).map((c) => c.discordId),
  );
  if (!suspects.size) return 0;

  const members = await listEmsMembersWithRoles(db);
  const actor = (m: (typeof members)[number]) =>
    resolveEmsActor({ discordId: m.discordId, roleIds: m.roleIds, mappings: map });
  const chiefs = members.filter((m) => isChief(actor(m))).map((m) => m.discordId);
  const day = now.toISOString().slice(0, 10);
  let warned = 0;
  for (const m of members) {
    if (!suspects.has(m.discordId)) continue;
    const a = actor(m);
    if (!hasDepartmentConflict(a)) continue;
    const departments = [...a.departments].sort() as EmsDepartment[];
    await writeEmsAudit(
      db,
      {
        actorId: null,
        action: "member.department_conflict",
        objectType: "member",
        objectId: m.discordId,
        newValue: { departments },
        summary: `${m.name}: роли двух отделов (${departments.join(", ")}) — предупреждены ${EMS_SITE_ROLE_INFO.cd.title} и ${EMS_SITE_ROLE_INFO.dcd.title}: ${chiefs.length}`,
      },
      now,
    );
    await notify(
      db,
      {
        recipients: chiefs.filter((id) => id !== m.discordId),
        category: "system",
        group: "system",
        title: "Роли двух отделов у одного человека",
        body: `${m.name}: ${departments.join(" и ")}. Доступ открыт к обоим отделам. Оставьте в Discord одну роль отдела.`,
        // Один раз в сутки на одну и ту же пару отделов: повторная выдача той же роли не спамит.
        dedupeKey: `dept-conflict:${m.discordId}:${departments.join("-")}:${day}`,
      },
      now,
    );
    warned += 1;
  }
  return warned;
}

/** Личная настройка интерфейса (JSON) или null. */
export async function getUserPref(db: Db, discordId: string, key: string): Promise<unknown> {
  const [row] = await db
    .select({ value: siteUserPrefs.value })
    .from(siteUserPrefs)
    .where(and(eq(siteUserPrefs.discordId, discordId), eq(siteUserPrefs.key, key)))
    .limit(1);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as unknown;
  } catch {
    return null;
  }
}

export async function setUserPref(
  db: Db,
  discordId: string,
  key: string,
  value: unknown,
  now = new Date(),
): Promise<void> {
  const json = JSON.stringify(value);
  await db
    .insert(siteUserPrefs)
    .values({ discordId, key, value: json, updatedAt: now })
    .onDuplicateKeyUpdate({ set: { value: json, updatedAt: now } });
}

/** Вход Discord пользователя сайта: ID записи Better Auth и разрешения последнего входа; null — нет. */
export async function getDiscordAccount(
  db: Db,
  userId: string,
): Promise<{ id: string; scopes: string[] } | null> {
  const [row] = await db
    .select({ id: authAccount.id, scope: authAccount.scope })
    .from(authAccount)
    .where(and(eq(authAccount.userId, userId), eq(authAccount.providerId, "discord")))
    .limit(1);
  return row ? { id: row.id, scopes: (row.scope ?? "").split(/[\s,]+/).filter(Boolean) } : null;
}

/** Discord ID пользователя сайта (Better Auth); null — нет такого. */
export async function getDiscordIdOfUser(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ discordId: authUser.discordId })
    .from(authUser)
    .where(eq(authUser.id, userId))
    .limit(1);
  return row?.discordId ? String(row.discordId) : null;
}
