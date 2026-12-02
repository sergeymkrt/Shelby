/** Предложения и анонимные голоса (database/suggestions.py старого бота). */
import { and, count, eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { suggestionVotes, suggestions } from "../schema";

export type SuggestionRow = typeof suggestions.$inferSelect;

export async function addSuggestion(db: Db, authorId: string, title: string, text: string): Promise<number> {
  const [result] = await db
    .insert(suggestions)
    .values({ authorId, title, text, status: "OPEN", createdAt: nowIso() })
    .$returningId();
  return result!.id;
}

/** Сколько предложений автора ещё ждут решения руководства. */
export async function countOpenSuggestions(db: Db, authorId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(suggestions)
    .where(and(eq(suggestions.authorId, authorId), eq(suggestions.status, "OPEN")));
  return Number(row?.n ?? 0);
}

export async function getSuggestion(db: Db, id: number): Promise<SuggestionRow | null> {
  const [row] = await db.select().from(suggestions).where(eq(suggestions.id, id)).limit(1);
  return row ?? null;
}

export async function setSuggestionMessage(
  db: Db,
  id: number,
  channelId: string,
  messageId: string,
): Promise<void> {
  await db.update(suggestions).set({ channelId, messageId }).where(eq(suggestions.id, id));
}

export async function deleteSuggestion(db: Db, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(suggestionVotes).where(eq(suggestionVotes.suggestionId, id));
    await tx.delete(suggestions).where(eq(suggestions.id, id));
  });
}

/** Принять или отклонить открытое предложение. false, если решение уже было. */
export async function decideSuggestion(
  db: Db,
  id: number,
  status: string,
  by: string,
  comment: string | null,
): Promise<boolean> {
  const [result] = await db
    .update(suggestions)
    .set({ status, decidedBy: by, decidedAt: nowIso(), decisionComment: comment })
    .where(and(eq(suggestions.id, id), eq(suggestions.status, "OPEN")));
  return result.affectedRows > 0;
}

/**
 * Голос за (1) или против (-1). Повторный такой же голос снимает его.
 * Возвращает итоговый голос участника (0 — голос снят).
 */
export async function voteSuggestion(
  db: Db,
  suggestionId: number,
  userId: string,
  vote: number,
): Promise<number> {
  const where = and(eq(suggestionVotes.suggestionId, suggestionId), eq(suggestionVotes.userId, userId));
  return db.transaction(async (tx) => {
    const [current] = await tx.select({ vote: suggestionVotes.vote }).from(suggestionVotes).where(where);
    if (current?.vote === vote) {
      await tx.delete(suggestionVotes).where(where);
      return 0;
    }
    if (!current) {
      await tx.insert(suggestionVotes).values({ suggestionId, userId, vote, createdAt: nowIso() });
    } else {
      await tx.update(suggestionVotes).set({ vote }).where(where);
    }
    return vote;
  });
}

/** [за, против]. */
export async function suggestionVoteCounts(db: Db, suggestionId: number): Promise<[number, number]> {
  const rows = await db
    .select({ vote: suggestionVotes.vote, n: count() })
    .from(suggestionVotes)
    .where(eq(suggestionVotes.suggestionId, suggestionId))
    .groupBy(suggestionVotes.vote);
  const counts = new Map(rows.map((r) => [Number(r.vote), Number(r.n)]));
  return [counts.get(1) ?? 0, counts.get(-1) ?? 0];
}
