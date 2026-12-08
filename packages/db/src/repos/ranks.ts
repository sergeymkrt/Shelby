/**
 * Ранги EMS: текущий ранг и история. Смена ранга — одна транзакция: проверка, что ранг не поменял
 * кто-то другой (expectedFrom), запись, история и журнал действий.
 */
import { mskDayStart, promotedToday, rankActionKey, rankActionKind } from "@shelby/core/site";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import type { Db } from "../client";
import { emsRankHistory, emsRanks } from "../schema";
import { recordEmsAction } from "./actions";
import { writeEmsAudit } from "./ems";

export async function getEmsRank(db: Db, discordId: string): Promise<number | null> {
  const [row] = await db
    .select({ rank: emsRanks.rank })
    .from(emsRanks)
    .where(eq(emsRanks.discordId, discordId))
    .limit(1);
  return row?.rank ?? null;
}

/** Ранги всех, у кого он выдан: Discord ID → ранг. */
export async function listEmsRanks(db: Db): Promise<Map<string, number>> {
  const rows = await db.select({ discordId: emsRanks.discordId, rank: emsRanks.rank }).from(emsRanks);
  return new Map(rows.map((r) => [r.discordId, r.rank]));
}

/** Ранги и с какого момента они у людей. */
export async function listEmsRanksSince(
  db: Db,
  ids?: readonly string[],
): Promise<Map<string, { rank: number; since: Date }>> {
  if (ids && !ids.length) return new Map();
  const rows = await db
    .select({ discordId: emsRanks.discordId, rank: emsRanks.rank, since: emsRanks.updatedAt })
    .from(emsRanks)
    .where(ids ? inArray(emsRanks.discordId, [...ids]) : undefined);
  return new Map(rows.map((r) => [r.discordId, { rank: r.rank, since: r.since }]));
}

export async function getEmsRanks(db: Db, ids: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const rows = await db
      .select({ discordId: emsRanks.discordId, rank: emsRanks.rank })
      .from(emsRanks)
      .where(inArray(emsRanks.discordId, unique.slice(i, i + 500)));
    for (const r of rows) out.set(r.discordId, r.rank);
  }
  return out;
}

export interface RankHistoryRow {
  id: number;
  rankFrom: number | null;
  rankTo: number;
  auditUrl: string | null;
  at: Date;
  by: string | null;
}

export async function listEmsRankHistory(db: Db, discordId: string, limit = 50): Promise<RankHistoryRow[]> {
  return db
    .select({
      id: emsRankHistory.id,
      rankFrom: emsRankHistory.rankFrom,
      rankTo: emsRankHistory.rankTo,
      auditUrl: emsRankHistory.auditUrl,
      at: emsRankHistory.at,
      by: emsRankHistory.by,
    })
    .from(emsRankHistory)
    .where(eq(emsRankHistory.discordId, discordId))
    .orderBy(desc(emsRankHistory.id))
    .limit(limit);
}

export type SetRankResult = { ok: true } | { ok: false; reason: "conflict" | "same" | "daily" };

/**
 * Выдать или сменить ранг. expectedFrom — ранг, который видел тот, кто меняет (null — не выдан):
 * если за это время его поменял другой — conflict, ничего не пишем.
 */
export async function setEmsRank(
  db: Db,
  input: {
    discordId: string;
    rank: number;
    expectedFrom: number | null;
    auditUrl: string | null;
    /** Для журнала служебных действий (§9.6): имя сотрудника и его отдел. */
    subjectName?: string | null;
    department?: string;
    /** Руководство правит ранг в карточке: «раз в сутки» не действует (№108). */
    anyTime?: boolean;
  },
  by: string,
  now = new Date(),
): Promise<SetRankResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ rank: emsRanks.rank })
      .from(emsRanks)
      .where(eq(emsRanks.discordId, input.discordId))
      .for("update");
    const from = current?.rank ?? null;
    if (from !== input.expectedFrom) return { ok: false, reason: "conflict" } as const;
    if (from === input.rank) return { ok: false, reason: "same" } as const;
    // Повышение — раз в календарные сутки МСК (№78).
    if (!input.anyTime && from !== null && input.rank > from) {
      const today = await tx
        .select({ rankFrom: emsRankHistory.rankFrom, rankTo: emsRankHistory.rankTo, at: emsRankHistory.at })
        .from(emsRankHistory)
        .where(and(eq(emsRankHistory.discordId, input.discordId), gte(emsRankHistory.at, mskDayStart(now))));
      if (promotedToday(today, now)) return { ok: false, reason: "daily" } as const;
    }
    if (current)
      await tx
        .update(emsRanks)
        .set({ rank: input.rank, updatedAt: now, updatedBy: by })
        .where(eq(emsRanks.discordId, input.discordId));
    else
      await tx
        .insert(emsRanks)
        .values({ discordId: input.discordId, rank: input.rank, updatedAt: now, updatedBy: by });
    const [hist] = await tx.insert(emsRankHistory).values({
      discordId: input.discordId,
      rankFrom: from,
      rankTo: input.rank,
      auditUrl: input.auditUrl,
      at: now,
      by,
    });
    const act = rankActionKind(from, input.rank);
    await recordEmsAction(
      tx,
      {
        actorId: by,
        kind: act.kind,
        objectKey: rankActionKey(hist.insertId),
        result: act.result,
        subjectId: input.discordId,
        department: input.department ?? "",
        summary: `${input.subjectName ? `${input.subjectName}: ` : ""}${from === null ? `выдан ранг ${input.rank}` : `ранг ${from} → ${input.rank}`}`,
        link: input.auditUrl,
      },
      now,
    );
    await writeEmsAudit(
      tx,
      {
        actorId: by,
        action: from === null ? "rank.grant" : "rank.change",
        objectType: "rank",
        objectId: input.discordId,
        oldValue: from,
        newValue: { rank: input.rank, auditUrl: input.auditUrl },
        summary:
          from === null
            ? `Выдан ранг ${input.rank}`
            : `Ранг ${from} → ${input.rank}${input.auditUrl ? ` (аудит: ${input.auditUrl})` : ""}`,
      },
      now,
    );
    return { ok: true } as const;
  });
}

/**
 * Тестовая панель бота EMS (только тестовый сервер, TEST_TOOLS): ранг ставит сам человек, без истории и
 * журнала служебных действий — иначе тестовые щелчки попали бы в рейтинги. null — ранг снять.
 * В журнал аудита — с пометкой «тест».
 */
export async function setEmsRankForTest(db: Db, discordId: string, rank: number | null, now = new Date()) {
  const [current] = await db
    .select({ rank: emsRanks.rank })
    .from(emsRanks)
    .where(eq(emsRanks.discordId, discordId));
  const from = current?.rank ?? null;
  if (from === rank) return;
  if (rank === null) await db.delete(emsRanks).where(eq(emsRanks.discordId, discordId));
  else
    await db
      .insert(emsRanks)
      .values({ discordId, rank, updatedAt: now, updatedBy: discordId })
      .onDuplicateKeyUpdate({ set: { rank, updatedAt: now, updatedBy: discordId } });
  await writeEmsAudit(
    db,
    {
      actorId: discordId,
      action: "rank.test",
      objectType: "rank",
      objectId: discordId,
      oldValue: from,
      newValue: { rank },
      summary: rank === null ? "Тест: ранг снят" : `Тест: ранг ${from ?? "—"} → ${rank}`,
    },
    now,
  );
}
