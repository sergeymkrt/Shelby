import "server-only";

import {
  ContractsCtx,
  type ContractsNotifier,
  formatMoney,
  getSettings,
  invalidateCache,
  Setting,
} from "@shelby/core";
import {
  contractStats,
  countBelow,
  familyMovement,
  createContractsStore,
  getSetting,
  homeStats,
  listFamilyMembersWithRoles,
  memberPoints,
  memberWarnings,
  pointsStats,
  recentFamilyBotJobs,
  type StatsPeriod,
  warningStats,
} from "@shelby/db/site";
import { parsePeriod, PERIODS, type PeriodKey } from "./bot-stats-periods";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";

async function names(): Promise<Map<string, string>> {
  const members = await listFamilyMembersWithRoles(getDb());
  return new Map(members.map((m) => [m.discordId, m.name]));
}

async function contractSettings() {
  invalidateCache();
  const ctx = new ContractsCtx(
    createContractsStore(getDb()),
    { log: async () => {} },
    new Proxy({}, { get: () => () => Promise.resolve() }) as ContractsNotifier,
    "site",
  );
  return getSettings(ctx);
}

async function lowThreshold(): Promise<number | null> {
  const raw = await getSetting(getDb(), Setting.PUNISHMENTS);
  const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>).low_points : null;
  return typeof v === "number" && Number.isInteger(v) ? v : null;
}

/** Задание старше минуты не выполнено — бот, похоже, выключен или не видит базу. */
const STALE_JOB_MS = 60_000;

/** Главная панели: состояние бота и показатели за период. */
export async function loadHomeStats(period: StatsPeriod) {
  const db = getDb();
  const [stats, threshold, jobs, ctx, members] = await Promise.all([
    homeStats(db, period),
    lowThreshold(),
    recentFamilyBotJobs(db, 20),
    loadFamilyCheckContext(),
    listFamilyMembersWithRoles(db),
  ]);
  const below = threshold === null ? null : await countBelow(db, threshold);
  const family = ctx.familyRoleId ? members.filter((m) => m.roleIds.includes(ctx.familyRoleId!)) : [];
  const moved = period.since ? await familyMovement(db, period.since) : null;
  const inFamily = new Set(family.map((m) => m.discordId));
  const joined = moved ? moved.joined.filter((id) => inFamily.has(id)).length : null;
  const left = moved ? moved.left : null;
  const pending = jobs.filter((j) => j.status === "pending");
  const stale = pending.some((j) => Date.now() - j.createdAt.getTime() > STALE_JOB_MS);
  const lastDone = jobs.find((j) => j.doneAt)?.doneAt ?? null;
  const failed = jobs.filter((j) => j.status === "failed").length;
  return {
    ...stats,
    points: { ...stats.points, below, threshold },
    family: { count: ctx.familyRoleId ? family.length : null, joined, left },
    bot: { pending: pending.length, stale, lastDone, failed },
  };
}

/** Статистика контрактов: обзор, по опциям, топ; при выбранном участнике — его показатели. */
export async function loadContractStats(
  period: StatsPeriod,
  memberId: string | null,
  categoryId: number | null,
) {
  const db = getDb();
  const [s, stats, who] = await Promise.all([
    contractSettings(),
    contractStats(db, { ...period, memberId, categoryId }),
    names(),
  ]);
  const money = (v: number) => formatMoney(v, s);
  return {
    ...stats,
    approvedSum: money(stats.approvedSum),
    paidSum: money(stats.paidSum),
    byOption: stats.byOption.map((r) => ({
      ...r,
      label: `${r.category} → ${r.option}`,
      sumText: money(r.sum),
    })),
    top: stats.top.map((r) => ({ ...r, name: who.get(r.memberId) ?? r.memberId, sumText: money(r.sum) })),
  };
}

export async function loadWarningStats(
  period: StatsPeriod,
  memberId: string | null,
  authorId: string | null,
) {
  const db = getDb();
  const [stats, who, list] = await Promise.all([
    warningStats(db, { ...period, memberId, authorId }),
    names(),
    memberId ? memberWarnings(db, memberId) : Promise.resolve(null),
  ]);
  return {
    ...stats,
    byAuthor: stats.byAuthor.map((r) => ({ ...r, name: who.get(r.authorId) ?? r.authorId })),
    member: list?.map((w) => ({
      id: w.id,
      reason: w.reason,
      active: !!w.active,
      createdAt: w.createdAt,
      expiresAt: w.expiresAt,
      removedAt: w.removedAt,
      removeReason: w.removeReason,
      author: who.get(w.authorId) ?? w.authorId,
      removedBy: w.removedBy ? (who.get(w.removedBy) ?? w.removedBy) : null,
    })),
  };
}

export const POINT_KINDS: Record<string, string> = {
  contract: "За контракты",
  warning: "За выговоры",
  manual: "Вручную",
};

export async function loadPointsStats(period: StatsPeriod, memberId: string | null) {
  const db = getDb();
  const threshold = await lowThreshold();
  const [stats, who, member] = await Promise.all([
    pointsStats(db, period, threshold),
    names(),
    memberId ? memberPoints(db, memberId) : Promise.resolve(null),
  ]);
  return {
    ...stats,
    threshold,
    top: stats.top.map((r) => ({ ...r, name: who.get(r.memberId) ?? r.memberId })),
    member: member
      ? {
          points: member.points,
          hasProfile: member.hasProfile,
          history: member.history.map((h) => ({
            ...h,
            author: who.get(h.authorId) ?? h.authorId,
            kindText: POINT_KINDS[h.kind] ?? h.kind,
          })),
        }
      : null,
  };
}

export { parsePeriod, PERIODS, type PeriodKey };
