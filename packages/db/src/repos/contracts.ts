/**
 * Контракты: каталог (категории и опции), отчёты, выплаты, ответственные роли, опубликованные панели
 * (database/contracts.py старого бота). Бизнес-правила — в @shelby/core (contracts/service.ts), здесь только
 * запросы. Смена статуса отчёта и пометка выплаченных — условными UPDATE, чтобы два одновременных действия
 * не прошли дважды.
 */
import {
  DuplicateKeyError,
  GENERAL,
  PayoutConflict,
  type BindingFlag,
  type ClearKind,
  type ContractsStore,
} from "@shelby/core";
import { and, asc, count, desc, eq, gte, inArray, lt, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso, upsertSet } from "../helpers";
import {
  contractCategories as cats,
  contractNotifyPrefs as notifyPrefs,
  contractOptions as opts,
  contractPanels as panels,
  contractPayouts as payouts,
  contractReports as reports,
  contractRoleBindings as bindings,
} from "../schema";
import { changePoints } from "./points";
import { getSetting, setSetting } from "./settings";
import { getUser } from "./users";

const NEW_BINDING_DEFAULTS = { mention: 1, canReview: 1, canPayout: 1, canCatalog: 0, canSettings: 0 };
const FLAG_COLUMN = {
  mention: "mention",
  can_review: "canReview",
  can_payout: "canPayout",
  can_catalog: "canCatalog",
  can_settings: "canSettings",
} as const;

/** IntegrityError: нарушен уникальный ключ (MySQL 1062). */
async function unique<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const code =
      (error as { errno?: number; cause?: { errno?: number } }).errno ??
      (error as { cause?: { errno?: number } }).cause?.errno;
    if (code === 1062) throw new DuplicateKeyError(String(error));
    throw error;
  }
}

const affected = (result: unknown) => (result as [{ affectedRows: number }])[0].affectedRows;

type StatsFilter = { since?: string | null; until?: string | null; categoryId?: number | null };

function statsFilter(filter: StatsFilter): SQL[] {
  const where: SQL[] = [eq(reports.status, "APPROVED")];
  if (filter.since) where.push(gte(reports.createdAt, filter.since));
  if (filter.until) where.push(lt(reports.createdAt, filter.until));
  if (filter.categoryId !== null && filter.categoryId !== undefined)
    where.push(eq(reports.categoryId, filter.categoryId));
  return where;
}

export function createContractsStore(db: Db): ContractsStore {
  return {
    getSetting: (key) => getSetting(db, key),
    setSetting: (key, value, updatedBy) => setSetting(db, key, value, updatedBy),

    // ---------------- Категории ----------------
    async listCategories(activeOnly = false) {
      const optionsCount = sql<number>`(select count(${opts.id}) from ${opts} where ${opts.categoryId} = ${cats.id})`;
      const rows = await db
        .select({ category: cats, optionsCount })
        .from(cats)
        .where(activeOnly ? eq(cats.isActive, 1) : undefined)
        .orderBy(asc(cats.position), asc(cats.name));
      return rows.map((r) => ({ ...r.category, optionsCount: Number(r.optionsCount) }));
    },
    async getCategory(id) {
      const [row] = await db.select().from(cats).where(eq(cats.id, id)).limit(1);
      return row ?? null;
    },
    addCategory: (values) =>
      unique(async () => {
        const [result] = await db
          .insert(cats)
          .values({ ...(values as typeof cats.$inferInsert), createdAt: nowIso() })
          .$returningId();
        return result!.id;
      }),
    updateCategory: (id, values) =>
      unique(async () => {
        await db.update(cats).set(values).where(eq(cats.id, id));
      }),
    /** Удаляет категорию, её опции и переопределения ролей. */
    async deleteCategory(id) {
      await db.transaction(async (tx) => {
        await tx.delete(bindings).where(eq(bindings.categoryId, id));
        await tx.delete(opts).where(eq(opts.categoryId, id));
        await tx.delete(cats).where(eq(cats.id, id));
      });
    },

    // ---------------- Опции ----------------
    listOptions(categoryId, activeOnly = false) {
      const where = activeOnly
        ? and(eq(opts.categoryId, categoryId), eq(opts.isActive, 1))
        : eq(opts.categoryId, categoryId);
      return db.select().from(opts).where(where).orderBy(asc(opts.position), asc(opts.name));
    },
    async getOption(id) {
      const [row] = await db.select().from(opts).where(eq(opts.id, id)).limit(1);
      return row ?? null;
    },
    addOption: (values) =>
      unique(async () => {
        const [result] = await db
          .insert(opts)
          .values({ ...(values as typeof opts.$inferInsert), createdAt: nowIso() })
          .$returningId();
        return result!.id;
      }),
    updateOption: (id, values) =>
      unique(async () => {
        await db.update(opts).set(values).where(eq(opts.id, id));
      }),
    async deleteOption(id) {
      await db.delete(opts).where(eq(opts.id, id));
    },

    // ---------------- Отчёты ----------------
    async countReports(filter) {
      const where: SQL[] = [];
      if (filter.categoryId !== undefined) where.push(eq(reports.categoryId, filter.categoryId));
      if (filter.optionId !== undefined) where.push(eq(reports.optionId, filter.optionId));
      if (filter.memberId !== undefined) where.push(eq(reports.memberId, filter.memberId));
      const [row] = await db
        .select({ n: count(reports.id) })
        .from(reports)
        .where(and(...where));
      return Number(row?.n ?? 0);
    },
    async addReport(values) {
      const [result] = await db
        .insert(reports)
        .values({ ...values, status: "PENDING", paid: 0, createdAt: nowIso() })
        .$returningId();
      return result!.id;
    },
    async getReport(id) {
      const [row] = await db.select().from(reports).where(eq(reports.id, id)).limit(1);
      return row ?? null;
    },
    /** Только для отката подачи, если сообщение отчёта не удалось отправить. */
    async deleteReport(id) {
      await db.delete(reports).where(eq(reports.id, id));
    },
    async setReportMessage(id, channelId, messageId, imageUrl, imageKey) {
      const values: Partial<typeof reports.$inferInsert> = { channelId, messageId };
      if (imageUrl) values.imageUrl = imageUrl;
      if (imageKey) values.imageKey = imageKey;
      await db.update(reports).set(values).where(eq(reports.id, id));
    },
    /** PENDING → status. false, если отчёт уже рассмотрен (или его нет). */
    async reviewReport(id, status, reviewerId, reason) {
      const result = await db
        .update(reports)
        .set({ status, reviewedBy: reviewerId, reviewedAt: nowIso(), rejectReason: reason })
        .where(and(eq(reports.id, id), eq(reports.status, "PENDING")));
      return affected(result) > 0;
    },
    /**
     * Одна транзакция: выбрать одобренные (и отклонённые) невыплаченные отчёты, пометить их выплаченными
     * по списку id, создать запись выплаты. PENDING не трогаются. Если пометить удалось не все выбранные
     * строки — PayoutConflict, транзакция откатывается.
     */
    claimPayout(actorId, includeRejected, build) {
      const statuses = includeRejected ? ["APPROVED", "REJECTED"] : ["APPROVED"];
      return db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(reports)
          .where(and(eq(reports.paid, 0), inArray(reports.status, statuses)))
          .orderBy(asc(reports.id))
          .for("update");
        if (rows.length === 0) return [null, [], []];
        const ids = rows.map((r) => r.id);
        const marked = affected(
          await tx
            .update(reports)
            .set({ paid: 1 })
            .where(and(inArray(reports.id, ids), eq(reports.paid, 0))),
        );
        if (marked !== ids.length) throw new PayoutConflict();
        const approved = rows.filter((r) => r.status === "APPROVED");
        const rejected = rows.filter((r) => r.status === "REJECTED");
        const fields = build(approved);
        const [inserted] = await tx
          .insert(payouts)
          .values({
            actorId,
            approvedCount: approved.length,
            rejectedCount: rejected.length,
            createdAt: nowIso(),
            ...fields,
          })
          .$returningId();
        const payoutId = inserted!.id;
        await tx.update(reports).set({ payoutId }).where(inArray(reports.id, ids));
        const [payout] = await tx.select().from(payouts).where(eq(payouts.id, payoutId));
        return [payout!, approved, rejected];
      });
    },
    listPayouts(limit = 10) {
      return db.select().from(payouts).orderBy(desc(payouts.id)).limit(limit);
    },
    async getPayout(id) {
      const [row] = await db.select().from(payouts).where(eq(payouts.id, id)).limit(1);
      return row ?? null;
    },

    // ---------------- Статистика (только APPROVED) ----------------
    /** [сумма, число отчётов, топ-10 опций]. */
    async memberStats(memberId, filter) {
      const where = and(eq(reports.memberId, memberId), ...statsFilter(filter));
      const [totals] = await db
        .select({ total: sql<string>`coalesce(sum(${reports.totalAmount}), 0)`, n: count(reports.id) })
        .from(reports)
        .where(where);
      const total = sql<string>`sum(${reports.totalAmount})`;
      const rows = await db
        .select({
          categoryName: reports.categoryName,
          optionName: reports.optionName,
          total,
          cnt: count(reports.id),
        })
        .from(reports)
        .where(where)
        .groupBy(reports.optionId, reports.categoryName, reports.optionName)
        .orderBy(desc(total))
        .limit(10);
      return [
        Number(totals?.total ?? 0),
        Number(totals?.n ?? 0),
        rows.map((r) => ({ ...r, total: Number(r.total), cnt: Number(r.cnt) })),
      ];
    },
    async top(limit, filter) {
      const total = sql<string>`sum(${reports.totalAmount})`;
      const rows = await db
        .select({ memberId: reports.memberId, total, cnt: count(reports.id) })
        .from(reports)
        .where(and(...statsFilter(filter)))
        .groupBy(reports.memberId)
        .orderBy(desc(total))
        .limit(limit);
      return rows.map((r) => ({ ...r, total: Number(r.total), cnt: Number(r.cnt) }));
    },

    // ---------------- Ответственные роли ----------------
    listBindings() {
      return db.select().from(bindings).orderBy(asc(bindings.categoryId), asc(bindings.id));
    },
    /**
     * Делает набор ролей области равным roleIds: новые с флагами по умолчанию, снятые удаляются,
     * флаги оставшихся не меняются. Возвращает [добавленные, убранные].
     */
    syncRoles(categoryId, roleIds, actorId) {
      const wanted = [...new Set([...roleIds].map((r) => BigInt(r).toString()))];
      return db.transaction(async (tx) => {
        const current = new Set(
          (
            await tx
              .select({ roleId: bindings.roleId })
              .from(bindings)
              .where(eq(bindings.categoryId, categoryId))
          ).map((r) => r.roleId),
        );
        const added = wanted.filter((r) => !current.has(r));
        const removed = [...current]
          .filter((r) => !wanted.includes(r))
          .sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
        if (removed.length > 0) {
          await tx
            .delete(bindings)
            .where(and(eq(bindings.categoryId, categoryId), inArray(bindings.roleId, removed)));
        }
        const ts = nowIso();
        for (const roleId of added) {
          await tx
            .insert(bindings)
            .values({ categoryId, roleId, updatedBy: actorId, createdAt: ts, ...NEW_BINDING_DEFAULTS });
        }
        return [added, removed] as [string[], string[]];
      });
    },
    async setBindingFlag(categoryId, roleId, flag: BindingFlag, value, actorId) {
      const column = FLAG_COLUMN[flag];
      const result = await db
        .update(bindings)
        .set({ [column]: value ? 1 : 0, updatedBy: actorId })
        .where(and(eq(bindings.categoryId, categoryId), eq(bindings.roleId, roleId)));
      return affected(result) > 0;
    },

    // ---------------- Панели ----------------
    async addPanel(channelId, messageId) {
      await db.insert(panels).values({ channelId, messageId, createdAt: nowIso() });
    },
    listPanels() {
      return db.select().from(panels);
    },
    async deletePanel(messageId) {
      await db.delete(panels).where(eq(panels.messageId, messageId));
    },

    // ---------------- Личные настройки уведомлений ----------------
    async getNotifyPref(memberId) {
      const [row] = await db.select().from(notifyPrefs).where(eq(notifyPrefs.memberId, memberId)).limit(1);
      return row ?? null;
    },
    async setNotifyPref(memberId, delivery, events) {
      const values = { delivery, events: [...events].sort().join(","), updatedAt: nowIso() };
      await db
        .insert(notifyPrefs)
        .values({ memberId, ...values })
        .onDuplicateKeyUpdate(upsertSet(notifyPrefs, ["delivery", "events", "updatedAt"]));
    },
    async deleteNotifyPref(memberId) {
      await db.delete(notifyPrefs).where(eq(notifyPrefs.memberId, memberId));
    },

    // ---------------- Очистка ----------------
    async countData(kind: ClearKind, memberId) {
      const total = async (
        table: typeof reports | typeof cats | typeof opts | typeof payouts | typeof panels,
        where?: SQL,
      ) => {
        const [row] = await db.select({ n: count() }).from(table).where(where);
        return Number(row?.n ?? 0);
      };
      if (kind === "user_reports")
        return { reports: await total(reports, eq(reports.memberId, memberId ?? "0")) };
      const result: Record<string, number> = { reports: await total(reports) };
      if (kind === "categories" || kind === "all") {
        result.categories = await total(cats);
        result.options = await total(opts);
      }
      if (kind === "all") {
        result.payouts = await total(payouts);
        result.panels = await total(panels);
      }
      return result;
    },
    /**
     * reports — все отчёты; user_reports — отчёты участника; categories — каталог вместе с отчётами;
     * all — ещё и история выплат и панели. Настройки и общие ответственные роли не трогаются.
     */
    clearData(kind: ClearKind, memberId) {
      return db.transaction(async (tx) => {
        const result: Record<string, number> = {};
        if (kind === "user_reports") {
          result.reports = affected(await tx.delete(reports).where(eq(reports.memberId, memberId ?? "0")));
          return result;
        }
        result.reports = affected(await tx.delete(reports));
        if (kind === "categories" || kind === "all") {
          await tx.delete(bindings).where(ne(bindings.categoryId, GENERAL));
          result.options = affected(await tx.delete(opts));
          result.categories = affected(await tx.delete(cats));
        }
        if (kind === "all") {
          result.payouts = affected(await tx.delete(payouts));
          result.panels = affected(await tx.delete(panels));
        }
        return result;
      });
    },

    getUser: (memberId) => getUser(db, memberId),
    changePoints: (memberId, authorId, delta, reason) =>
      changePoints(db, memberId, authorId, { delta, reason }),
  };
}

/** Фильтр отчётов для сайта (вкладка «Контракты → Отчёты»). paid: false — не выплаченные. */
export interface ContractReportFilter {
  status?: "PENDING" | "APPROVED" | "REJECTED" | null;
  paid?: boolean | null;
  categoryId?: number | null;
  memberId?: string | null;
}

function reportWhere(f: ContractReportFilter): SQL | undefined {
  const where: SQL[] = [];
  if (f.status) where.push(eq(reports.status, f.status));
  if (f.paid !== null && f.paid !== undefined) where.push(eq(reports.paid, f.paid ? 1 : 0));
  if (f.categoryId) where.push(eq(reports.categoryId, f.categoryId));
  if (f.memberId) where.push(eq(reports.memberId, f.memberId));
  return where.length ? and(...where) : undefined;
}

/** Отчёты по фильтру, новые сверху, и сколько их всего. */
export async function listContractReports(db: Db, filter: ContractReportFilter, limit = 50, offset = 0) {
  const where = reportWhere(filter);
  const [rows, [total]] = await Promise.all([
    db.select().from(reports).where(where).orderBy(desc(reports.id)).limit(limit).offset(offset),
    db.select({ n: count() }).from(reports).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

/** Одобренные невыплаченные и отклонённые незакрытые — то, что заберёт следующая выплата (для расчёта). */
export async function listPayoutCandidates(db: Db, includeRejected: boolean) {
  return db
    .select()
    .from(reports)
    .where(
      and(
        eq(reports.paid, 0),
        inArray(reports.status, includeRejected ? ["APPROVED", "REJECTED"] : ["APPROVED"]),
      ),
    )
    .orderBy(asc(reports.id));
}
