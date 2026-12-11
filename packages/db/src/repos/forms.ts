/**
 * Формы EMS (этап 5): конструктор и версии (Ж3), черновики заполнения, заявки и их история (§8),
 * файлы в бакете, каналы сервера EMS для отправки копий.
 *
 * Переходы статусов — атомарным UPDATE с условием на текущий статус: два проверяющих не возьмут одну
 * заявку, повторное нажатие ничего не сломает (§14.2). Сообщения в Discord — через ems_outbox в той же
 * транзакции, что и статус: статус в базе меняется первым.
 */
import { randomBytes } from "node:crypto";
import {
  type FormAnswers,
  type OutboxMessage,
  type SubmissionAction,
  type SubmissionStatus,
  submissionActionKey,
} from "@shelby/core/site";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { Db } from "../client";
import {
  emsChannels,
  emsFormDrafts,
  emsForms,
  emsFormVersions,
  emsMedia,
  emsOutbox,
  emsSubmissionEvents,
  emsSubmissions,
  siteNotifications,
} from "../schema";
import { cancelEmsActions, recordEmsAction, submissionRound } from "./actions";
import { writeEmsAudit } from "./ems";
import { enqueueOutbox, type NotifyInput, notify } from "./site";

// ---------------- Каналы сервера EMS ----------------

export interface EmsChannelSnapshot {
  channelId: string;
  name: string;
  type: number;
  position: number;
  parentName: string | null;
}

const CHANNEL_UPDATE = {
  name: sql`values(${emsChannels.name})`,
  type: sql`values(${emsChannels.type})`,
  position: sql`values(${emsChannels.position})`,
  parentName: sql`values(${emsChannels.parentName})`,
  deletedAt: sql`null`,
  updatedAt: sql`values(${emsChannels.updatedAt})`,
};
const channelRow = (c: EmsChannelSnapshot, now: Date) => ({
  ...c,
  name: c.name.slice(0, 100),
  parentName: c.parentName?.slice(0, 100) ?? null,
  deletedAt: null,
  updatedAt: now,
});

export async function upsertEmsChannel(db: Db, channel: EmsChannelSnapshot, now = new Date()): Promise<void> {
  await db.insert(emsChannels).values(channelRow(channel, now)).onDuplicateKeyUpdate({ set: CHANNEL_UPDATE });
}

export async function markEmsChannelDeleted(db: Db, channelId: string, now = new Date()): Promise<void> {
  await db
    .update(emsChannels)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(emsChannels.channelId, channelId), isNull(emsChannels.deletedAt)));
}

/** Полная сверка текстовых каналов: на сервере ровно эти, остальные помечаются удалёнными. */
export async function syncEmsChannels(
  db: Db,
  channels: readonly EmsChannelSnapshot[],
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    if (channels.length)
      await tx
        .insert(emsChannels)
        .values(channels.map((c) => channelRow(c, now)))
        .onDuplicateKeyUpdate({ set: CHANNEL_UPDATE });
    await tx
      .update(emsChannels)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        channels.length
          ? and(
              isNull(emsChannels.deletedAt),
              notInArray(
                emsChannels.channelId,
                channels.map((c) => c.channelId),
              ),
            )
          : isNull(emsChannels.deletedAt),
      );
  });
}

/** Текстовые (0) и объявлений (5) — для копии формы; голосовые (2) и трибуны (13) — для экзаменов. */
const CHANNEL_TYPES = { text: [0, 5], voice: [2, 13] } as const;

/** Канал, который добавил техадминистратор: текстовый — с вебхуком, голосовой — без. */
export interface EmsChannelInput {
  channelId: string;
  name: string;
  type: number;
  parentName?: string | null;
  webhook?: { id: string; token: string } | null;
}

/** Добавить или обновить канал (/admin/discord). Удалённый с тем же ID возвращается. */
export async function saveEmsChannel(db: Db, c: EmsChannelInput, now = new Date()): Promise<void> {
  const row = {
    channelId: c.channelId,
    name: c.name.slice(0, 100),
    type: c.type,
    position: 0,
    parentName: c.parentName?.slice(0, 100) || null,
    webhookId: c.webhook?.id ?? null,
    webhookToken: c.webhook?.token ?? null,
    deletedAt: null,
    updatedAt: now,
  };
  await db
    .insert(emsChannels)
    .values(row)
    .onDuplicateKeyUpdate({
      set: {
        name: row.name,
        type: row.type,
        parentName: row.parentName,
        webhookId: row.webhookId,
        webhookToken: row.webhookToken,
        deletedAt: null,
        updatedAt: now,
      },
    });
}

/** Убрать канал из списка: вебхук забываем, запись остаётся (на неё ссылаются старые настройки). */
export async function removeEmsChannel(db: Db, channelId: string, now = new Date()): Promise<void> {
  await db
    .update(emsChannels)
    .set({ deletedAt: now, updatedAt: now, webhookId: null, webhookToken: null })
    .where(eq(emsChannels.channelId, channelId));
}

/** Вебхук канала для бота EMS; null — канала нет в списке или у него нет вебхука. */
export async function getEmsChannelWebhook(
  db: Db,
  channelId: string,
): Promise<{ id: string; token: string } | null> {
  const [row] = await db
    .select({ id: emsChannels.webhookId, token: emsChannels.webhookToken })
    .from(emsChannels)
    .where(and(eq(emsChannels.channelId, channelId), isNull(emsChannels.deletedAt)));
  return row?.id && row.token ? { id: row.id, token: row.token } : null;
}

/** Колонки канала без секрета вебхука: список уходит на страницы сайта. */
const CHANNEL_COLUMNS = {
  channelId: emsChannels.channelId,
  name: emsChannels.name,
  type: emsChannels.type,
  position: emsChannels.position,
  parentName: emsChannels.parentName,
  webhookId: emsChannels.webhookId,
  deletedAt: emsChannels.deletedAt,
  updatedAt: emsChannels.updatedAt,
};

/** Каналы сервера, кроме удалённых: по категории, потом по названию. По умолчанию — текстовые. Без секрета вебхука. */
export async function listEmsChannels(db: Db, kind: keyof typeof CHANNEL_TYPES = "text") {
  return db
    .select(CHANNEL_COLUMNS)
    .from(emsChannels)
    .where(and(isNull(emsChannels.deletedAt), inArray(emsChannels.type, [...CHANNEL_TYPES[kind]])))
    .orderBy(sql`coalesce(${emsChannels.parentName}, '')`, emsChannels.position, emsChannels.name);
}

// ---------------- Формы (Ж3) ----------------

export type EmsFormRow = typeof emsForms.$inferSelect;

export interface EmsFormSettings {
  title: string;
  description: string;
  department: string;
  audience: string;
  rightsObject: string;
  reportKind: string | null;
  anonymous: boolean;
  channelId: string | null;
  /** Кадровая форма (Д5): задаётся только при создании стандартной формы. */
  staffKind?: string | null;
}

export async function listEmsForms(db: Db): Promise<EmsFormRow[]> {
  return db.select().from(emsForms).orderBy(emsForms.department, emsForms.title);
}

export async function getEmsForm(db: Db, id: number): Promise<EmsFormRow | null> {
  const [row] = await db.select().from(emsForms).where(eq(emsForms.id, id)).limit(1);
  return row ?? null;
}

export async function getEmsFormBySlug(db: Db, slug: string): Promise<EmsFormRow | null> {
  const [row] = await db.select().from(emsForms).where(eq(emsForms.slug, slug)).limit(1);
  return row ?? null;
}

/** Новая форма с черновиком схемы (по умолчанию пустым). false — адрес (slug) занят. */
export async function createEmsForm(
  db: Db,
  { draft, ...input }: EmsFormSettings & { slug: string; draft?: string },
  by: string,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsForms)
      .ignore()
      .values({
        ...input,
        draft: draft ?? JSON.stringify({ questions: [] }),
        createdAt: now,
        createdBy: by,
        updatedAt: now,
        updatedBy: by,
      });
    if (!res.affectedRows) return null;
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "form.create",
        objectType: "form",
        objectId: String(res.insertId),
        newValue: input,
        summary: `Создана форма «${input.title}»`,
      },
      now,
    );
    return res.insertId;
  });
}

/**
 * Готовая форма сразу с первой опубликованной версией (стандартные формы повышения). null — адрес занят:
 * повторное создание ничего не дублирует.
 */
export async function createPublishedEmsForm(
  db: Db,
  input: EmsFormSettings & { slug: string },
  schema: string,
  by: string,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsForms)
      .ignore()
      .values({
        ...input,
        draft: schema,
        publishedVersion: 1,
        createdAt: now,
        createdBy: by,
        updatedAt: now,
        updatedBy: by,
      });
    if (!res.affectedRows) return null;
    const id = res.insertId;
    await tx
      .insert(emsFormVersions)
      .values({ formId: id, version: 1, title: input.title, schema, publishedAt: now, publishedBy: by });
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "form.create",
        objectType: "form",
        objectId: String(id),
        newValue: input,
        summary: `Создана и опубликована стандартная форма «${input.title}»`,
      },
      now,
    );
    return id;
  });
}

/**
 * Отчёт на повышение для отдела ("" — High Staff): опубликованный и не в архиве; если таких несколько —
 * самый ранний.
 */
export const findPromotionForm = (db: Db, department: string) => findReportForm(db, department, "promotion");

/** Опубликованная форма отчёта отдела ("" — High Staff) нужного вида; первая по номеру. */
export async function findReportForm(
  db: Db,
  department: string,
  kind: "promotion" | "weekly",
): Promise<EmsFormRow | null> {
  const [row] = await db
    .select()
    .from(emsForms)
    .where(
      and(
        eq(emsForms.department, department),
        eq(emsForms.rightsObject, "reports"),
        eq(emsForms.reportKind, kind),
        isNotNull(emsForms.publishedVersion),
        isNull(emsForms.archivedAt),
      ),
    )
    .orderBy(asc(emsForms.id))
    .limit(1);
  return row ?? null;
}

/**
 * Сохранить настройки и черновик схемы. revision — номер правки, которую видел редактор: если форму
 * за это время сохранил другой, вернётся конфликт и ничего не перезапишется.
 */
export async function saveEmsFormDraft(
  db: Db,
  id: number,
  input: EmsFormSettings & { draft: string },
  revision: number,
  by: string,
  now = new Date(),
): Promise<{ ok: true; revision: number } | { ok: false }> {
  const [res] = await db
    .update(emsForms)
    .set({ ...input, draftRevision: revision + 1, updatedAt: now, updatedBy: by })
    .where(and(eq(emsForms.id, id), eq(emsForms.draftRevision, revision)));
  return res.affectedRows ? { ok: true, revision: revision + 1 } : { ok: false };
}

/** Опубликовать черновик как новую версию. Возвращает номер версии или null (форму изменили). */
export async function publishEmsForm(
  db: Db,
  id: number,
  revision: number,
  schema: string,
  by: string,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [form] = await tx.select().from(emsForms).where(eq(emsForms.id, id)).for("update");
    if (!form || form.draftRevision !== revision) return null;
    const version = (form.publishedVersion ?? 0) + 1;
    await tx
      .insert(emsFormVersions)
      .values({ formId: id, version, title: form.title, schema, publishedAt: now, publishedBy: by });
    await tx
      .update(emsForms)
      .set({ publishedVersion: version, archivedAt: null, updatedAt: now, updatedBy: by })
      .where(eq(emsForms.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "form.publish",
        objectType: "form",
        objectId: String(id),
        newValue: { version },
        summary: `Форма «${form.title}»: опубликована версия ${version}`,
      },
      now,
    );
    return version;
  });
}

/** Снять форму с подачи (архив) или вернуть. Поданные заявки остаются. */
export async function setEmsFormArchived(
  db: Db,
  id: number,
  archived: boolean,
  by: string,
  now = new Date(),
): Promise<boolean> {
  const [res] = await db
    .update(emsForms)
    .set({ archivedAt: archived ? now : null, updatedAt: now, updatedBy: by })
    .where(eq(emsForms.id, id));
  if (res.affectedRows)
    await writeEmsAudit(
      db,
      {
        actorId: by,
        action: archived ? "form.archive" : "form.restore",
        objectType: "form",
        objectId: String(id),
        summary: archived ? `Форма №${id} снята с подачи` : `Форма №${id} снова принимает заявки`,
      },
      now,
    );
  return res.affectedRows > 0;
}

/** Сколько заявок подано по форме: от этого зависит, кто может её удалить. */
export async function countEmsFormSubmissions(db: Db, formId: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(emsSubmissions)
    .where(eq(emsSubmissions.formId, formId));
  return Number(row?.n ?? 0);
}

/**
 * Копия формы (Ж3): настройки и черновик схемы исходной, новые название, адрес и отдел. Копия не
 * опубликована и не снята с подачи, заявки и версии не копируются. null — адрес занят или исходной нет.
 */
export async function cloneEmsForm(
  db: Db,
  sourceId: number,
  input: { slug: string; title: string; department: string },
  by: string,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [src] = await tx.select().from(emsForms).where(eq(emsForms.id, sourceId)).limit(1);
    if (!src) return null;
    const [res] = await tx
      .insert(emsForms)
      .ignore()
      .values({
        ...input,
        description: src.description,
        audience: src.audience,
        rightsObject: src.rightsObject,
        reportKind: src.reportKind,
        anonymous: src.anonymous,
        channelId: src.channelId,
        draft: src.draft,
        createdAt: now,
        createdBy: by,
        updatedAt: now,
        updatedBy: by,
      });
    if (!res.affectedRows) return null;
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "form.clone",
        objectType: "form",
        objectId: String(res.insertId),
        newValue: { ...input, sourceId },
        summary: `Форма «${input.title}» создана копией «${src.title}»`,
      },
      now,
    );
    return res.insertId;
  });
}

/**
 * Удалить форму целиком: версии, черновики, заявки с историей, их уведомления и сообщения очереди
 * Discord. Отправленное в Discord остаётся там. Возвращает ключи файлов заявок — их удаляет из бакета
 * вызывающий после транзакции; null — формы нет.
 */
export async function deleteEmsForm(
  db: Db,
  id: number,
  by: string,
  now = new Date(),
): Promise<{ submissions: number; mediaKeys: string[] } | null> {
  return db.transaction(async (tx) => {
    const [form] = await tx.select().from(emsForms).where(eq(emsForms.id, id)).for("update");
    if (!form) return null;
    const subs = await tx
      .select({ id: emsSubmissions.id, token: emsSubmissions.token })
      .from(emsSubmissions)
      .where(eq(emsSubmissions.formId, id));
    const ids = subs.map((x) => x.id);
    let mediaKeys: string[] = [];
    if (ids.length) {
      mediaKeys = (
        await tx.select({ key: emsMedia.key }).from(emsMedia).where(inArray(emsMedia.submissionId, ids))
      ).map((m) => m.key);
      const notes = (
        await tx
          .select({ id: siteNotifications.id })
          .from(siteNotifications)
          .where(
            inArray(
              siteNotifications.link,
              subs.map((x) => `/r/${x.token}`),
            ),
          )
      ).map((n) => n.id);
      await tx.delete(emsOutbox).where(
        or(
          inArray(
            emsOutbox.dedupeKey,
            ids.map((x) => `submission:${x}`),
          ),
          notes.length ? inArray(emsOutbox.notificationId, notes) : sql`false`,
        ),
      );
      if (notes.length) await tx.delete(siteNotifications).where(inArray(siteNotifications.id, notes));
      await tx.delete(emsMedia).where(inArray(emsMedia.submissionId, ids));
      await tx.delete(emsSubmissionEvents).where(inArray(emsSubmissionEvents.submissionId, ids));
      await tx.delete(emsSubmissions).where(eq(emsSubmissions.formId, id));
    }
    await tx.delete(emsFormDrafts).where(eq(emsFormDrafts.formId, id));
    await tx.delete(emsFormVersions).where(eq(emsFormVersions.formId, id));
    await tx.delete(emsForms).where(eq(emsForms.id, id));
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: "form.delete",
        objectType: "form",
        objectId: String(id),
        oldValue: {
          slug: form.slug,
          title: form.title,
          department: form.department,
          submissions: ids.length,
        },
        summary: ids.length
          ? `Удалена форма «${form.title}» вместе с заявками (${ids.length})`
          : `Удалена форма «${form.title}»`,
      },
      now,
    );
    return { submissions: ids.length, mediaKeys };
  });
}

export async function getEmsFormVersion(db: Db, formId: number, version: number) {
  const [row] = await db
    .select()
    .from(emsFormVersions)
    .where(and(eq(emsFormVersions.formId, formId), eq(emsFormVersions.version, version)))
    .limit(1);
  return row ?? null;
}

/** Опубликованные и не снятые формы с их последней версией: каталог для подачи. */
export async function listPublishedEmsForms(db: Db) {
  return db
    .select({ form: emsForms, version: emsFormVersions })
    .from(emsForms)
    .innerJoin(
      emsFormVersions,
      and(eq(emsFormVersions.formId, emsForms.id), eq(emsFormVersions.version, emsForms.publishedVersion)),
    )
    .where(isNull(emsForms.archivedAt))
    .orderBy(emsForms.department, emsForms.title);
}

// ---------------- Черновики заполнения ----------------

export async function getEmsFillDraft(db: Db, formId: number, authorId: string) {
  const [row] = await db
    .select()
    .from(emsFormDrafts)
    .where(and(eq(emsFormDrafts.formId, formId), eq(emsFormDrafts.authorId, authorId)))
    .limit(1);
  return row ?? null;
}

export async function saveEmsFillDraft(
  db: Db,
  formId: number,
  authorId: string,
  answers: FormAnswers,
  parentId: number | null,
  now = new Date(),
): Promise<void> {
  await db
    .insert(emsFormDrafts)
    .values({ formId, authorId, answers: JSON.stringify(answers), parentId, updatedAt: now })
    .onDuplicateKeyUpdate({
      set: {
        answers: sql`values(${emsFormDrafts.answers})`,
        parentId: sql`values(${emsFormDrafts.parentId})`,
        updatedAt: sql`values(${emsFormDrafts.updatedAt})`,
      },
    });
}

export async function deleteEmsFillDraft(db: Db, formId: number, authorId: string): Promise<void> {
  await db
    .delete(emsFormDrafts)
    .where(and(eq(emsFormDrafts.formId, formId), eq(emsFormDrafts.authorId, authorId)));
}

/** Черновики человека с названием формы (В3). */
export async function listEmsFillDrafts(db: Db, authorId: string) {
  return db
    .select({ draft: emsFormDrafts, form: emsForms })
    .from(emsFormDrafts)
    .innerJoin(emsForms, eq(emsForms.id, emsFormDrafts.formId))
    .where(eq(emsFormDrafts.authorId, authorId))
    .orderBy(desc(emsFormDrafts.updatedAt));
}

// ---------------- Файлы ----------------

export async function registerEmsMedia(
  db: Db,
  input: { key: string; ownerId: string; kind: string; mime: string; size: number },
  now = new Date(),
): Promise<void> {
  await db.insert(emsMedia).values({ ...input, createdAt: now });
}

/** Кто загрузил файл; null — файла нет в ems_media. */
export async function getEmsMediaOwner(db: Db, key: string): Promise<string | null> {
  const [row] = await db
    .select({ ownerId: emsMedia.ownerId })
    .from(emsMedia)
    .where(eq(emsMedia.key, key))
    .limit(1);
  return row ? String(row.ownerId) : null;
}

/** Сколько файлов и байт человек загрузил за последние сутки (защита бакета от бесконечной загрузки). */
export async function countRecentEmsMedia(
  db: Db,
  ownerId: string,
  now = new Date(),
): Promise<{ files: number; bytes: number }> {
  const [row] = await db
    .select({ n: sql<number>`count(*)`, bytes: sql<number>`coalesce(sum(${emsMedia.size}), 0)` })
    .from(emsMedia)
    .where(
      and(
        eq(emsMedia.ownerId, ownerId),
        sql`${emsMedia.createdAt} > ${new Date(now.getTime() - 86_400_000)}`,
      ),
    );
  return { files: Number(row?.n ?? 0), bytes: Number(row?.bytes ?? 0) };
}

/**
 * Файлы, которые нельзя прикрепить к заявке: не загружены этим человеком или уже прикреплены к другой.
 * `submissionId` — своя заявка при правке: её файлы можно оставить.
 */
export async function foreignEmsMedia(
  db: Db,
  ownerId: string,
  keys: readonly string[],
  submissionId: number | null = null,
): Promise<string[]> {
  if (!keys.length) return [];
  const rows = await db
    .select()
    .from(emsMedia)
    .where(inArray(emsMedia.key, [...keys]));
  const ok = new Set(
    rows
      .filter((r) => r.ownerId === ownerId && (r.submissionId === null || r.submissionId === submissionId))
      .map((r) => r.key),
  );
  return keys.filter((k) => !ok.has(k));
}

/** Файлы, прикреплённые к заявке (для показа: вид файла). */
export async function listEmsMediaOf(db: Db, submissionId: number) {
  return db.select().from(emsMedia).where(eq(emsMedia.submissionId, submissionId));
}

// ---------------- Заявки ----------------

export type EmsSubmissionRow = typeof emsSubmissions.$inferSelect;
export type EmsSubmissionEventRow = typeof emsSubmissionEvents.$inferSelect;

export interface NewSubmission {
  formId: number;
  formVersion: number;
  authorId: string;
  authorName: string | null;
  staticId: string | null;
  answers: FormAnswers;
  mediaKeys: readonly string[];
  submitKey: string;
  parentId: number | null;
  /** Отчёт на повышение: ранг автора и целевой. */
  rankFrom?: number | null;
  rankTo?: number | null;
  /** Недельник вне окна подачи. */
  late?: boolean;
  normsVersion?: number | null;
  /** Кадровое заявление: отдел, по которому решается, и о ком оно (помогавший старший состав). */
  department?: string | null;
  subjectId?: string | null;
  subjectName?: string | null;
  /**
   * Решение не нужно (помощь старшего состава, №69): заявка сразу принята и засчитана помогавшему
   * действием в журнале.
   */
  accepted?: (
    id: number,
    token: string,
  ) => Omit<Parameters<typeof recordEmsAction>[1], "objectKey" | "result">;
  /** Канал формы: туда уйдёт копия. */
  channelId: string | null;
  /** Копия в канал по номеру и ссылке заявки. */
  embed: (number: number, token: string) => OutboxMessage;
}

/** Непредсказуемая часть публичной ссылки: 128 бит. */
const newToken = () => randomBytes(16).toString("base64url");

/**
 * Подать заявку (§8.1): запись, файлы, история, копия в канал — одной транзакцией; черновик удаляется.
 * Тот же submitKey второй раз не создаёт заявку — вернётся первая (duplicate: true).
 */
export async function createEmsSubmission(
  db: Db,
  input: NewSubmission,
  now = new Date(),
): Promise<{ id: number; token: string; duplicate: boolean }> {
  return db.transaction(async (tx) => {
    const token = newToken();
    const [res] = await tx
      .insert(emsSubmissions)
      .ignore()
      .values({
        formId: input.formId,
        formVersion: input.formVersion,
        authorId: input.authorId,
        authorName: input.authorName?.slice(0, 100) ?? null,
        staticId: input.staticId?.slice(0, 16) ?? null,
        answers: JSON.stringify(input.answers),
        status: input.accepted ? "approved" : "pending",
        decidedAt: input.accepted ? now : null,
        token,
        submitKey: input.submitKey,
        parentId: input.parentId,
        rankFrom: input.rankFrom ?? null,
        rankTo: input.rankTo ?? null,
        late: input.late ?? false,
        normsVersion: input.normsVersion ?? null,
        department: input.department?.slice(0, 8) ?? null,
        subjectId: input.subjectId ?? null,
        subjectName: input.subjectName?.slice(0, 100) ?? null,
        createdAt: now,
        updatedAt: now,
      });
    if (!res.affectedRows) {
      const [existing] = await tx
        .select({ id: emsSubmissions.id, token: emsSubmissions.token })
        .from(emsSubmissions)
        .where(eq(emsSubmissions.submitKey, input.submitKey));
      if (!existing) throw new Error("Заявка не записалась");
      return { ...existing, duplicate: true };
    }
    const id = res.insertId;
    if (input.mediaKeys.length)
      await tx
        .update(emsMedia)
        .set({ submissionId: id })
        .where(
          and(
            inArray(emsMedia.key, [...input.mediaKeys]),
            eq(emsMedia.ownerId, input.authorId),
            isNull(emsMedia.submissionId),
          ),
        );
    await tx.insert(emsSubmissionEvents).values({
      submissionId: id,
      at: now,
      actorId: input.authorId,
      action: "submit",
      toStatus: input.accepted ? "approved" : "pending",
    });
    if (input.accepted)
      await recordEmsAction(
        tx,
        { ...input.accepted(id, token), objectKey: `credit:${id}`, result: "approved" },
        now,
      );
    await tx
      .delete(emsFormDrafts)
      .where(and(eq(emsFormDrafts.formId, input.formId), eq(emsFormDrafts.authorId, input.authorId)));
    if (input.channelId)
      await enqueueOutbox(
        tx,
        {
          kind: "channel",
          target: input.channelId,
          message: input.embed(id, token),
          dedupeKey: `submission:${id}`,
        },
        now,
      );
    return { id, token, duplicate: false };
  });
}

export async function getEmsSubmissionByToken(db: Db, token: string): Promise<EmsSubmissionRow | null> {
  const [row] = await db.select().from(emsSubmissions).where(eq(emsSubmissions.token, token)).limit(1);
  return row ?? null;
}

export async function getEmsSubmission(db: Db, id: number): Promise<EmsSubmissionRow | null> {
  const [row] = await db.select().from(emsSubmissions).where(eq(emsSubmissions.id, id)).limit(1);
  return row ?? null;
}

export async function listEmsSubmissionEvents(
  db: Db,
  submissionId: number,
): Promise<EmsSubmissionEventRow[]> {
  return db
    .select()
    .from(emsSubmissionEvents)
    .where(eq(emsSubmissionEvents.submissionId, submissionId))
    .orderBy(emsSubmissionEvents.id);
}

/** Заявки человека с названием формы (В3); statuses — фильтр. */
export async function listMyEmsSubmissions(
  db: Db,
  authorId: string,
  opts: { statuses?: readonly SubmissionStatus[]; before?: number; limit?: number } = {},
) {
  return db
    .select({ submission: emsSubmissions, form: emsForms })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(
      and(
        eq(emsSubmissions.authorId, authorId),
        opts.statuses?.length ? inArray(emsSubmissions.status, [...opts.statuses]) : undefined,
        opts.before ? lt(emsSubmissions.id, opts.before) : undefined,
      ),
    )
    .orderBy(desc(emsSubmissions.id))
    .limit(opts.limit ?? 50);
}

/** Заявки всех форм, по которым нет решения, старые сверху: «Ждёт вас» (права — на сайте). */
export async function listOpenEmsSubmissions(db: Db, limit = 500) {
  return db
    .select({ submission: emsSubmissions, form: emsForms })
    .from(emsSubmissions)
    .innerJoin(emsForms, eq(emsForms.id, emsSubmissions.formId))
    .where(inArray(emsSubmissions.status, ["pending", "taken"]))
    .orderBy(asc(emsSubmissions.id))
    .limit(limit);
}

/** Заявки формы для страницы формы в Ж3: сначала ждущие и на рассмотрении. */
export async function listEmsFormSubmissions(db: Db, formId: number, limit = 100) {
  return db
    .select()
    .from(emsSubmissions)
    .where(eq(emsSubmissions.formId, formId))
    .orderBy(
      sql`case ${emsSubmissions.status} when 'pending' then 0 when 'taken' then 1 when 'revision' then 2 else 3 end`,
      desc(emsSubmissions.id),
    )
    .limit(limit);
}

export interface SubmissionChange {
  id: number;
  actorId: string;
  action: Exclude<SubmissionAction, "submit">;
  from: SubmissionStatus;
  to: SubmissionStatus;
  /** Действие только своего проверяющего (решение по взятой заявке). */
  reviewerId?: string;
  /** Действие только автора. */
  authorId?: string;
  /** Перехват брони: только если её взяли не позже этого времени. */
  takenBefore?: Date;
  comment?: string | null;
  /** Новые ответы (правка автором) и файлы, которые к ним прикрепить. */
  answers?: FormAnswers;
  mediaKeys?: readonly string[];
  /** Уведомить (автора о решении): на сайте и в ЛС, в той же транзакции. */
  notify?: NotifyInput;
  /** Решение — служебное действие проверяющего (§9.6): вид и описание для журнала. */
  log?: { kind: string; summary: string; link: string | null; department: string; subjectId: string };
  /**
   * Зачесть одобренную заявку другому человеку (помощь старшего состава — помогавшему): действие
   * пишется, когда заявка становится одобренной, и снимается, если решение меняют на отказ.
   */
  credit?: {
    actorId: string;
    kind: string;
    summary: string;
    link: string | null;
    department: string;
    subjectId: string;
  };
}

/**
 * Перевести заявку из статуса в статус, если она всё ещё в нём (и у того же проверяющего/автора).
 * false — кто-то успел раньше: статус уже другой. История и сообщения — в той же транзакции.
 */
export async function changeEmsSubmission(
  db: Db,
  change: SubmissionChange,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [before] = change.answers
      ? await tx
          .select({ answers: emsSubmissions.answers })
          .from(emsSubmissions)
          .where(eq(emsSubmissions.id, change.id))
      : [];
    const patch: Partial<typeof emsSubmissions.$inferInsert> = { status: change.to, updatedAt: now };
    if (change.action === "take" || change.action === "takeover")
      Object.assign(patch, { reviewerId: change.actorId, takenAt: now });
    if (change.action === "release") Object.assign(patch, { reviewerId: null, takenAt: null });
    if (["approve", "reject", "return", "override"].includes(change.action))
      Object.assign(patch, { decidedAt: now, decisionComment: change.comment ?? null });
    if (change.action === "override") patch.reviewerId = change.actorId;
    if (change.answers) patch.answers = JSON.stringify(change.answers);

    const [res] = await tx
      .update(emsSubmissions)
      .set(patch)
      .where(
        and(
          eq(emsSubmissions.id, change.id),
          eq(emsSubmissions.status, change.from),
          change.reviewerId ? eq(emsSubmissions.reviewerId, change.reviewerId) : undefined,
          change.authorId ? eq(emsSubmissions.authorId, change.authorId) : undefined,
          change.takenBefore ? lte(emsSubmissions.takenAt, change.takenBefore) : undefined,
        ),
      );
    if (!res.affectedRows) return false;

    if (change.mediaKeys?.length && change.authorId)
      await tx
        .update(emsMedia)
        .set({ submissionId: change.id })
        .where(
          and(
            inArray(emsMedia.key, [...change.mediaKeys]),
            eq(emsMedia.ownerId, change.authorId),
            or(isNull(emsMedia.submissionId), eq(emsMedia.submissionId, change.id)),
          ),
        );
    await tx.insert(emsSubmissionEvents).values({
      submissionId: change.id,
      at: now,
      actorId: change.actorId,
      action: change.action,
      fromStatus: change.from,
      toStatus: change.to,
      comment: change.comment?.slice(0, 1000) ?? null,
      previous: before?.answers ?? null,
    });
    if (change.log && ["approve", "reject", "return", "override"].includes(change.action)) {
      const objectKey = submissionActionKey(change.id, await submissionRound(tx, change.id));
      const kind = change.action === "override" ? "decision_override" : change.log.kind;
      if (change.action === "override")
        await cancelEmsActions(
          tx,
          {
            objectKey,
            by: change.actorId,
            reason: change.comment ?? "Решение изменено",
            keep: { actorId: change.actorId, kind },
          },
          now,
        );
      await recordEmsAction(
        tx,
        {
          actorId: change.actorId,
          kind,
          objectKey,
          result: change.to,
          subjectId: change.log.subjectId,
          department: change.log.department,
          summary: change.log.summary,
          link: change.log.link,
        },
        now,
      );
    }
    if (change.credit) {
      const objectKey = `credit:${change.id}`;
      if (change.to === "approved")
        await recordEmsAction(tx, { ...change.credit, objectKey, result: "approved" }, now);
      else if (change.action === "override")
        await cancelEmsActions(
          tx,
          { objectKey, by: change.actorId, reason: change.comment ?? "Решение изменено" },
          now,
        );
    }
    if (change.notify) await notify(tx, change.notify, now);
    return true;
  });
}

/** Мои заявления по статусам: для виджета на главной EMS. */
export async function countMyEmsSubmissions(db: Db, authorId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ status: emsSubmissions.status, n: count() })
    .from(emsSubmissions)
    .where(eq(emsSubmissions.authorId, authorId))
    .groupBy(emsSubmissions.status);
  return new Map(rows.map((r) => [r.status, Number(r.n)]));
}
