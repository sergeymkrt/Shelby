/**
 * Взыскания (Г5а, §10.2): проекты, выдача, отработка, обжалование, отмена, просрочка.
 * Переходы — UPDATE с условием на статус (повторный клик и гонка двух проверяющих ничего не ломают).
 * Ступень считается при вступлении в силу под блокировкой действующих выговоров сотрудника.
 * Каждое решение — в историю (ems_punishment_events) и журнал служебных действий (ems_actions).
 */
import {
  type PunishmentKind,
  type PunishmentRules,
  type PunishmentStatus,
  type PunishmentTrack,
  recordTrack,
  punishmentActionKey,
  punishmentRequestActionKey,
  punishmentSteps,
} from "@shelby/core/site";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, like, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { emsPunishmentEvents, emsPunishmentRequests, emsPunishments } from "../schema";
import { recordEmsAction } from "./actions";
import { notify, settleNotifications } from "./site";

export type EmsPunishmentRow = typeof emsPunishments.$inferSelect;
export type EmsPunishmentEventRow = typeof emsPunishmentEvents.$inferSelect;
export type EmsPunishmentRequestRow = typeof emsPunishmentRequests.$inferSelect;

const link = (id: number) => `/ems/work/discipline/${id}`;

async function event(
  db: Db,
  e: {
    punishmentId: number;
    actorId: string | null;
    action: string;
    from?: string | null;
    to?: string | null;
    comment?: string | null;
    data?: unknown;
  },
  now: Date,
) {
  await db.insert(emsPunishmentEvents).values({
    punishmentId: e.punishmentId,
    at: now,
    actorId: e.actorId,
    action: e.action,
    fromStatus: e.from ?? null,
    toStatus: e.to ?? null,
    comment: e.comment?.slice(0, 1000) ?? null,
    data: e.data === undefined ? null : JSON.stringify(e.data),
  });
}

const summaryOf = (p: { id: number; subjectName: string; kind: string }, kindTitle: string) =>
  `${kindTitle} №${p.id} — ${p.subjectName}`;

/**
 * Ввести в силу: ступень по действующим строгим выговорам того же сотрудника (по Discord ID, введённого
 * вручную — по Static ID). strict2 становится strict, а второй выговор — отдельной действующей записью
 * (её id — в ответе; null — второй нет). Блокировка строк не даёт двум одновременным выдачам получить одну ступень.
 */
async function activate(
  tx: Db,
  p: {
    id: number;
    subjectId: string | null;
    staticId: string | null;
    kind: string;
    track: string;
    department: string;
  },
  rules: PunishmentRules,
  rulesVersion: number | null,
  now: Date,
): Promise<number | null> {
  const who = p.subjectId
    ? eq(emsPunishments.subjectId, p.subjectId)
    : p.staticId
      ? eq(emsPunishments.staticId, p.staticId)
      : null;
  const active = who
    ? await tx
        .select({ id: emsPunishments.id })
        .from(emsPunishments)
        .where(and(who, eq(emsPunishments.status, "active"), eq(emsPunishments.kind, "strict")))
        .for("update")
    : [];
  const [step, second] = punishmentSteps(p.kind as PunishmentKind, recordTrack(p), active.length, rules, now);
  await tx
    .update(emsPunishments)
    .set({
      ...(p.kind === "strict2" ? { kind: "strict" } : {}),
      status: "active",
      activatedAt: now,
      step: step?.step ?? null,
      stepLimit: step?.limit ?? null,
      final: step?.final ?? false,
      dueAt: step?.dueAt ?? null,
      rulesVersion,
      updatedAt: now,
    })
    .where(eq(emsPunishments.id, p.id));
  if (!second) return null;
  const [row] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, p.id));
  const { id: _, ...copy } = row!;
  const [res] = await tx.insert(emsPunishments).values({
    ...copy,
    step: second.step,
    stepLimit: second.limit,
    final: second.final,
    dueAt: second.dueAt,
    // Ключ массовой операции — у первой записи: повтор отсекает она.
    batchKey: null,
  });
  await event(
    tx,
    {
      punishmentId: res.insertId,
      actorId: row!.decidedBy,
      action: "issue",
      to: "active",
      comment: `Вместе с №${p.id}`,
    },
    now,
  );
  return res.insertId;
}

/** Взыскание и второй выговор, выданный вместе с ним (strict2). */
export type EmsPunishmentResult = EmsPunishmentRow & { secondId: number | null };

export interface NewEmsPunishment {
  subjectId: string | null;
  subjectName: string;
  staticId: string | null;
  department: string;
  track: PunishmentTrack;
  kind: PunishmentKind;
  articleId: number | null;
  articleNumber: string;
  reason: string;
  /** JSON доказательств `{files, links}`. */
  evidence: string;
  authorId: string;
  /** Выдать сразу (HighStaff HAD, CD/DCD): правила для ступени; null — проект на одобрение. */
  issue: { rules: PunishmentRules; rulesVersion: number | null } | null;
  /** Массовое взыскание: повтор операции этому же сотруднику не создаёт второе. */
  batchKey?: string | null;
  /** Проект за неявку на брифинг (№119). */
  briefingId?: number | null;
  /** Проект выговора по проверке на прогулы. */
  truancyCheckId?: number | null;
  kindTitle: string;
}

/** Создать проект или выдать сразу. null — уже выдано в этой массовой операции. */
export async function createEmsPunishment(
  db: Db,
  input: NewEmsPunishment,
  now = new Date(),
): Promise<EmsPunishmentResult | null> {
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(emsPunishments)
      .ignore()
      .values({
        subjectId: input.subjectId,
        subjectName: input.subjectName.slice(0, 100),
        staticId: input.staticId,
        department: input.department,
        track: input.track,
        kind: input.kind,
        articleId: input.articleId,
        articleNumber: input.articleNumber.slice(0, 16),
        reason: input.reason,
        evidence: input.evidence,
        status: "pending",
        authorId: input.authorId,
        decidedBy: input.issue ? input.authorId : null,
        decidedAt: input.issue ? now : null,
        batchKey: input.batchKey ?? null,
        briefingId: input.briefingId ?? null,
        truancyCheckId: input.truancyCheckId ?? null,
        createdAt: now,
        updatedAt: now,
      });
    if (!res.affectedRows) return null;
    const id = res.insertId;
    await event(
      tx,
      {
        punishmentId: id,
        actorId: input.authorId,
        action: input.issue ? "issue" : "create",
        to: input.issue ? "active" : "pending",
      },
      now,
    );
    const secondId = input.issue
      ? await activate(tx, { id, ...input }, input.issue.rules, input.issue.rulesVersion, now)
      : null;
    await recordEmsAction(
      tx,
      {
        actorId: input.authorId,
        kind: input.issue ? "punishment_decision" : "punishment_draft",
        objectKey: punishmentActionKey(id),
        result: input.issue ? "issued" : "pending",
        subjectId: input.subjectId,
        department: input.department,
        summary: summaryOf({ id, ...input }, input.kindTitle),
        link: link(id),
      },
      now,
    );
    const [row] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, id));
    return { ...row!, secondId };
  });
}

export async function getEmsPunishment(db: Db, id: number): Promise<EmsPunishmentRow | null> {
  const [row] = await db.select().from(emsPunishments).where(eq(emsPunishments.id, id));
  return row ?? null;
}

/** Решение по проекту: одобрить (вступает в силу) или отклонить. null — статус уже другой. */
export async function decideEmsPunishment(
  db: Db,
  input: {
    id: number;
    actorId: string;
    approve: boolean;
    comment: string | null;
    rules: PunishmentRules;
    rulesVersion: number | null;
    kindTitle: string;
  },
  now = new Date(),
): Promise<EmsPunishmentResult | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, input.id)).for("update");
    if (!p || p.status !== "pending") return null;
    const to: PunishmentStatus = input.approve ? "active" : "rejected";
    await tx
      .update(emsPunishments)
      .set({
        // Одобренный становится действующим в activate: до подсчёта ступени он ещё не в счёте.
        status: input.approve ? "pending" : to,
        decidedBy: input.actorId,
        decidedAt: now,
        decisionComment: input.comment?.slice(0, 1000) ?? null,
        updatedAt: now,
      })
      .where(eq(emsPunishments.id, p.id));
    await settleProject(tx, p.id, now);
    const secondId = input.approve ? await activate(tx, p, input.rules, input.rulesVersion, now) : null;
    await event(
      tx,
      {
        punishmentId: p.id,
        actorId: input.actorId,
        action: input.approve ? "approve" : "reject",
        from: "pending",
        to,
        comment: input.comment,
      },
      now,
    );
    // Круг — сколько раз автор исправлял отклонённый проект: решение по исправленному — новое действие,
    // отказ при этом из статистики не пропадает.
    const [round] = await tx
      .select({ n: count() })
      .from(emsPunishmentEvents)
      .where(and(eq(emsPunishmentEvents.punishmentId, p.id), eq(emsPunishmentEvents.action, "resubmit")));
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "punishment_decision",
        objectKey: `${punishmentActionKey(p.id)}:${Number(round?.n ?? 0)}`,
        result: input.approve ? "approved" : "rejected",
        subjectId: p.subjectId,
        department: p.department,
        summary: summaryOf(p, input.kindTitle),
        link: link(p.id),
      },
      now,
    );
    const [row] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, p.id));
    return { ...row!, secondId };
  });
}

/** Автор исправляет отклонённый проект и отправляет снова. false — статус уже другой или не автор. */
export async function resubmitEmsPunishment(
  db: Db,
  input: {
    id: number;
    authorId: string;
    patch: Pick<
      NewEmsPunishment,
      | "subjectId"
      | "subjectName"
      | "staticId"
      | "department"
      | "track"
      | "kind"
      | "articleId"
      | "articleNumber"
      | "reason"
      | "evidence"
    >;
  },
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, input.id)).for("update");
    if (!p || p.status !== "rejected" || p.authorId !== input.authorId) return false;
    await tx
      .update(emsPunishments)
      .set({
        ...input.patch,
        status: "pending",
        decidedBy: null,
        decidedAt: null,
        decisionComment: null,
        updatedAt: now,
      })
      .where(eq(emsPunishments.id, p.id));
    await event(
      tx,
      {
        punishmentId: p.id,
        actorId: input.authorId,
        action: "resubmit",
        from: "rejected",
        to: "pending",
        data: {
          subjectName: p.subjectName,
          kind: p.kind,
          articleNumber: p.articleNumber,
          reason: p.reason,
          evidence: p.evidence,
        },
      },
      now,
    );
    return true;
  });
}

/** Автор отзывает свой проект (на одобрении или отклонённый). */
export async function withdrawEmsPunishment(
  db: Db,
  id: number,
  authorId: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, id)).for("update");
    if (!p || p.authorId !== authorId || (p.status !== "pending" && p.status !== "rejected")) return false;
    await tx
      .update(emsPunishments)
      .set({ status: "withdrawn", updatedAt: now })
      .where(eq(emsPunishments.id, id));
    await settleProject(tx, id, now);
    await event(
      tx,
      { punishmentId: id, actorId: authorId, action: "withdraw", from: p.status, to: "withdrawn" },
      now,
    );
    return true;
  });
}

/** Проект решён или отозван: уведомления «ждёт одобрения» больше не новые. */
const settleProject = (tx: Db, id: number, now: Date) =>
  settleNotifications(
    tx,
    { keys: [`punishment:${id}:pending`], prefixes: [`punishment:${id}:resubmit:`] },
    now,
  );

/** Закрыть открытые отработку и обжалование взыскания (оно перестало действовать). */
async function closeRequests(tx: Db, punishmentId: number, comment: string, now: Date) {
  const open = await tx
    .select({ id: emsPunishmentRequests.id })
    .from(emsPunishmentRequests)
    .where(
      and(eq(emsPunishmentRequests.punishmentId, punishmentId), eq(emsPunishmentRequests.status, "pending")),
    );
  await settleNotifications(
    tx,
    { keys: [`punishment:${punishmentId}:overdue`, ...open.map((r) => `punishment-request:${r.id}`)] },
    now,
  );
  await tx
    .update(emsPunishmentRequests)
    .set({ status: "withdrawn", pendingKey: null, decidedAt: now, comment })
    .where(
      and(eq(emsPunishmentRequests.punishmentId, punishmentId), eq(emsPunishmentRequests.status, "pending")),
    );
}

/** Отменить действующее взыскание (по правам, с причиной): аннулировано, запись остаётся. */
export async function cancelEmsPunishment(
  db: Db,
  input: { id: number; actorId: string; comment: string; kindTitle: string },
  now = new Date(),
): Promise<EmsPunishmentRow | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, input.id)).for("update");
    if (!p || p.status !== "active") return null;
    await tx
      .update(emsPunishments)
      .set({
        status: "annulled",
        closedAt: now,
        closedBy: input.actorId,
        closeComment: input.comment.slice(0, 1000),
        updatedAt: now,
      })
      .where(eq(emsPunishments.id, p.id));
    await closeRequests(tx, p.id, "Взыскание отменено", now);
    await event(
      tx,
      {
        punishmentId: p.id,
        actorId: input.actorId,
        action: "cancel",
        from: "active",
        to: "annulled",
        comment: input.comment,
      },
      now,
    );
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "punishment_decision",
        objectKey: `${punishmentActionKey(p.id)}:cancel`,
        result: "annulled",
        subjectId: p.subjectId,
        department: p.department,
        summary: summaryOf(p, input.kindTitle),
        link: link(p.id),
      },
      now,
    );
    const [row] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, p.id));
    return row!;
  });
}

// ---------------- Отработка и обжалование ----------------

/** Подать отработку или обжалование. null — такое же уже на рассмотрении или взыскание не действует. */
export async function createEmsPunishmentRequest(
  db: Db,
  input: {
    punishmentId: number;
    kind: "workoff" | "appeal";
    authorId: string;
    body: string;
    evidence: string;
  },
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(emsPunishments)
      .where(eq(emsPunishments.id, input.punishmentId))
      .for("update");
    if (!p || p.status !== "active") return null;
    const [res] = await tx
      .insert(emsPunishmentRequests)
      .ignore()
      .values({
        punishmentId: p.id,
        kind: input.kind,
        authorId: input.authorId,
        body: input.body,
        evidence: input.evidence,
        status: "pending",
        pendingKey: `${p.id}:${input.kind}`,
        createdAt: now,
      });
    if (!res.affectedRows) return null;
    await event(tx, { punishmentId: p.id, actorId: input.authorId, action: `${input.kind}_request` }, now);
    return res.insertId;
  });
}

export async function getEmsPunishmentRequest(db: Db, id: number): Promise<EmsPunishmentRequestRow | null> {
  const [row] = await db.select().from(emsPunishmentRequests).where(eq(emsPunishmentRequests.id, id));
  return row ?? null;
}

export async function listEmsPunishmentRequests(db: Db, punishmentId: number) {
  return db
    .select()
    .from(emsPunishmentRequests)
    .where(eq(emsPunishmentRequests.punishmentId, punishmentId))
    .orderBy(desc(emsPunishmentRequests.id));
}

/**
 * Решение по отработке или обжалованию. Принято: отработка — взыскание отработано, обжалование —
 * аннулировано. null — уже решено или взыскание перестало действовать.
 */
export async function decideEmsPunishmentRequest(
  db: Db,
  input: { requestId: number; actorId: string; approve: boolean; comment: string | null; kindTitle: string },
  now = new Date(),
): Promise<{ request: EmsPunishmentRequestRow; punishment: EmsPunishmentRow } | null> {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(emsPunishmentRequests)
      .where(eq(emsPunishmentRequests.id, input.requestId))
      .for("update");
    if (!r || r.status !== "pending") return null;
    const [p] = await tx
      .select()
      .from(emsPunishments)
      .where(eq(emsPunishments.id, r.punishmentId))
      .for("update");
    if (!p || p.status !== "active") return null;
    await tx
      .update(emsPunishmentRequests)
      .set({
        status: input.approve ? "approved" : "rejected",
        pendingKey: null,
        reviewerId: input.actorId,
        decidedAt: now,
        comment: input.comment?.slice(0, 1000) ?? null,
      })
      .where(eq(emsPunishmentRequests.id, r.id));
    await settleNotifications(tx, { keys: [`punishment-request:${r.id}`] }, now);
    const to: PunishmentStatus | null = input.approve
      ? r.kind === "workoff"
        ? "worked_off"
        : "annulled"
      : null;
    if (to) {
      await tx
        .update(emsPunishments)
        .set({
          status: to,
          closedAt: now,
          closedBy: input.actorId,
          closeComment: input.comment?.slice(0, 1000) ?? null,
          updatedAt: now,
        })
        .where(eq(emsPunishments.id, p.id));
      await closeRequests(
        tx,
        p.id,
        to === "worked_off" ? "Взыскание отработано" : "Взыскание аннулировано",
        now,
      );
    }
    await event(
      tx,
      {
        punishmentId: p.id,
        actorId: input.actorId,
        action: `${r.kind}_${input.approve ? "approve" : "reject"}`,
        from: to ? "active" : null,
        to,
        comment: input.comment,
      },
      now,
    );
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "punishment_request",
        objectKey: punishmentRequestActionKey(r.id),
        result: input.approve ? (to ?? "approved") : "rejected",
        subjectId: p.subjectId,
        department: p.department,
        summary: `${r.kind === "workoff" ? "Отработка" : "Обжалование"}: ${summaryOf(p, input.kindTitle)}`,
        link: link(p.id),
      },
      now,
    );
    const [request] = await tx.select().from(emsPunishmentRequests).where(eq(emsPunishmentRequests.id, r.id));
    const [punishment] = await tx.select().from(emsPunishments).where(eq(emsPunishments.id, p.id));
    return { request: request!, punishment: punishment! };
  });
}

// ---------------- Списки ----------------

export interface PunishmentFilters {
  statuses?: readonly string[];
  /** Видимые отделы; undefined — все. */
  departments?: readonly string[];
  subjectId?: string;
  kind?: string;
  article?: string;
  /** Имя или Static ID. */
  q?: string;
  from?: Date;
  to?: Date;
  overdue?: boolean;
  /** Действующие на пределе: ждут итоговой меры. */
  final?: boolean;
  authorId?: string;
  before?: number;
  limit?: number;
}

export async function listEmsPunishments(db: Db, f: PunishmentFilters = {}, now = new Date()) {
  const q = f.q?.trim().replace(/[%_\\]/g, "");
  return db
    .select()
    .from(emsPunishments)
    .where(
      and(
        f.statuses?.length ? inArray(emsPunishments.status, [...f.statuses]) : undefined,
        f.departments
          ? f.departments.length
            ? inArray(emsPunishments.department, [...f.departments])
            : sql`false`
          : undefined,
        f.subjectId ? eq(emsPunishments.subjectId, f.subjectId) : undefined,
        // Проект «2/3» — тоже строгий выговор.
        f.kind
          ? inArray(emsPunishments.kind, f.kind === "strict" ? ["strict", "strict2"] : [f.kind])
          : undefined,
        f.article ? eq(emsPunishments.articleNumber, f.article) : undefined,
        q ? or(like(emsPunishments.subjectName, `%${q}%`), eq(emsPunishments.staticId, q)) : undefined,
        f.from ? gte(emsPunishments.createdAt, f.from) : undefined,
        f.to ? lt(emsPunishments.createdAt, f.to) : undefined,
        f.overdue ? and(eq(emsPunishments.status, "active"), lte(emsPunishments.dueAt, now)) : undefined,
        f.final ? and(eq(emsPunishments.status, "active"), eq(emsPunishments.final, true)) : undefined,
        f.authorId ? eq(emsPunishments.authorId, f.authorId) : undefined,
        f.before ? lt(emsPunishments.id, f.before) : undefined,
      ),
    )
    .orderBy(desc(emsPunishments.id))
    .limit(f.limit ?? 100);
}

/** Сколько у сотрудника действующих строгих выговоров — для предпросмотра ступени. */
export async function countActiveStrict(db: Db, subjects: readonly string[]): Promise<Map<string, number>> {
  if (!subjects.length) return new Map();
  const rows = await db
    .select({ id: emsPunishments.subjectId, n: count() })
    .from(emsPunishments)
    .where(
      and(
        inArray(emsPunishments.subjectId, [...subjects]),
        eq(emsPunishments.status, "active"),
        eq(emsPunishments.kind, "strict"),
      ),
    )
    .groupBy(emsPunishments.subjectId);
  return new Map(rows.map((r) => [r.id!, Number(r.n)]));
}

/** Отработки и обжалования на рассмотрении — с взысканием (видимые отделы; undefined — все). */
export async function listPendingPunishmentRequests(db: Db, departments?: readonly string[]) {
  return db
    .select({ request: emsPunishmentRequests, punishment: emsPunishments })
    .from(emsPunishmentRequests)
    .innerJoin(emsPunishments, eq(emsPunishments.id, emsPunishmentRequests.punishmentId))
    .where(
      and(
        eq(emsPunishmentRequests.status, "pending"),
        departments
          ? departments.length
            ? inArray(emsPunishments.department, [...departments])
            : sql`false`
          : undefined,
      ),
    )
    .orderBy(emsPunishmentRequests.id)
    .limit(200);
}

export async function listEmsPunishmentEvents(db: Db, punishmentId: number) {
  return db
    .select()
    .from(emsPunishmentEvents)
    .where(eq(emsPunishmentEvents.punishmentId, punishmentId))
    .orderBy(emsPunishmentEvents.id);
}

/** Счётчики дашборда Г5а. */
export async function punishmentDashboard(db: Db, departments?: readonly string[], now = new Date()) {
  const scope = departments
    ? departments.length
      ? inArray(emsPunishments.department, [...departments])
      : sql`false`
    : undefined;
  const byStatus = await db
    .select({ status: emsPunishments.status, n: count() })
    .from(emsPunishments)
    .where(and(scope, inArray(emsPunishments.status, ["pending", "active"])))
    .groupBy(emsPunishments.status);
  const [overdue] = await db
    .select({ n: count() })
    .from(emsPunishments)
    .where(
      and(
        scope,
        eq(emsPunishments.status, "active"),
        isNotNull(emsPunishments.dueAt),
        lte(emsPunishments.dueAt, now),
      ),
    );
  const [finals] = await db
    .select({ n: count() })
    .from(emsPunishments)
    .where(and(scope, eq(emsPunishments.status, "active"), eq(emsPunishments.final, true)));
  const [requests] = await db
    .select({ n: count() })
    .from(emsPunishmentRequests)
    .innerJoin(emsPunishments, eq(emsPunishments.id, emsPunishmentRequests.punishmentId))
    .where(and(scope, eq(emsPunishmentRequests.status, "pending")));
  const s = new Map(byStatus.map((r) => [r.status, Number(r.n)]));
  return {
    pending: s.get("pending") ?? 0,
    active: s.get("active") ?? 0,
    overdue: Number(overdue?.n ?? 0),
    final: Number(finals?.n ?? 0),
    requests: Number(requests?.n ?? 0),
  };
}

// ---------------- Просрочка ----------------

/**
 * Пометить просроченную отработку (решено 2026-12-04: следующий выговор не выдаётся сам — статьи нет):
 * запись в историю, уведомление выдавшему (HighStaff HAD) и сотруднику. Один раз на взыскание.
 * Вызывает бот EMS по расписанию.
 */
export async function flagOverduePunishments(db: Db, now = new Date()): Promise<number> {
  const due = await db
    .select()
    .from(emsPunishments)
    .where(
      and(
        eq(emsPunishments.status, "active"),
        lte(emsPunishments.dueAt, now),
        isNull(emsPunishments.overdueAt),
      ),
    )
    .limit(100);
  let flagged = 0;
  for (const p of due) {
    const ok = await db.transaction(async (tx) => {
      const [res] = await tx
        .update(emsPunishments)
        .set({ overdueAt: now, updatedAt: now })
        .where(
          and(
            eq(emsPunishments.id, p.id),
            eq(emsPunishments.status, "active"),
            isNull(emsPunishments.overdueAt),
          ),
        );
      if (!res.affectedRows) return false;
      await event(tx, { punishmentId: p.id, actorId: null, action: "overdue" }, now);
      if (p.decidedBy)
        await notify(
          tx,
          {
            recipients: [p.decidedBy],
            category: "discipline",
            group: "rv_discipline",
            tone: "bad",
            title: `Просрочена отработка взыскания №${p.id}`,
            body: `${p.subjectName}: срок отработки истёк. Решите, выдавать ли следующее взыскание.`,
            link: link(p.id),
            dedupeKey: `punishment:${p.id}:overdue`,
          },
          now,
        );
      if (p.subjectId)
        await notify(
          tx,
          {
            recipients: [p.subjectId],
            category: "discipline",
            group: "mine_discipline",
            tone: "bad",
            title: `Истёк срок отработки взыскания №${p.id}`,
            body: "Старший состав решит, что делать дальше.",
            link: "/ems/me/discipline",
            dedupeKey: `punishment:${p.id}:overdue`,
          },
          now,
        );
      return true;
    });
    if (ok) flagged++;
  }
  return flagged;
}
