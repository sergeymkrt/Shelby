/** SCoin и столы блэкджека (веб-панель → «Развлечения»). Время — ISO UTC (`toISOString`). */
import type { ScoinKind } from "@shelby/core";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { blackjackTables, scoinAccounts, scoinHistory } from "../schema";

export type ScoinAccountRow = typeof scoinAccounts.$inferSelect;
export type ScoinHistoryRow = typeof scoinHistory.$inferSelect;
export type BlackjackTableRow = typeof blackjackTables.$inferSelect;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export class ScoinShortage extends Error {
  constructor(readonly balance: number) {
    super("Недостаточно SCoin");
  }
}

async function addHistory(
  tx: Db | Tx,
  userId: string,
  delta: number,
  balanceAfter: number,
  kind: ScoinKind,
  note: string | null,
  actorId: string | null,
  at: string,
) {
  await tx.insert(scoinHistory).values({ userId, delta, balanceAfter, kind, note, actorId, createdAt: at });
}

/** Счёт игрока; нет — создаётся со стартовым балансом (запись «Стартовый баланс»). */
export async function ensureScoinAccount(
  db: Db,
  userId: string,
  start: number,
  now = new Date(),
): Promise<ScoinAccountRow> {
  const at = now.toISOString();
  return db.transaction(async (tx) => {
    const [res] = await tx
      .insert(scoinAccounts)
      .ignore()
      .values({ userId, balance: start, createdAt: at, updatedAt: at });
    if (res.affectedRows > 0) await addHistory(tx, userId, start, start, "start", null, null, at);
    const [row] = await tx.select().from(scoinAccounts).where(eq(scoinAccounts.userId, userId)).for("update");
    return row!;
  });
}

export async function getScoinAccount(db: Db, userId: string): Promise<ScoinAccountRow | null> {
  const [row] = await db.select().from(scoinAccounts).where(eq(scoinAccounts.userId, userId)).limit(1);
  return row ?? null;
}

/**
 * Изменить баланс: delta > 0 — начислить, < 0 — списать (не уходит в минус: ScoinShortage).
 * Возвращает новый баланс.
 */
export async function changeScoin(
  db: Db,
  userId: string,
  delta: number,
  kind: ScoinKind,
  note: string | null = null,
  actorId: string | null = null,
  now = new Date(),
): Promise<number> {
  const at = now.toISOString();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(scoinAccounts).where(eq(scoinAccounts.userId, userId)).for("update");
    if (!row) throw new ScoinShortage(0);
    const next = row.balance + delta;
    if (next < 0) throw new ScoinShortage(row.balance);
    await tx
      .update(scoinAccounts)
      .set({ balance: next, updatedAt: at })
      .where(eq(scoinAccounts.userId, userId));
    await addHistory(tx, userId, delta, next, kind, note, actorId, at);
    return next;
  });
}

/** Правка администратора с сайта: выдать, списать (до нуля) или установить. Счёта нет — создаётся. */
export async function adminScoin(
  db: Db,
  userId: string,
  op: "add" | "sub" | "set",
  amount: number,
  actorId: string,
  note: string | null,
  start: number,
  now = new Date(),
): Promise<{ old: number; next: number }> {
  await ensureScoinAccount(db, userId, start, now);
  const at = now.toISOString();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(scoinAccounts).where(eq(scoinAccounts.userId, userId)).for("update");
    const old = row!.balance;
    const next = op === "add" ? old + amount : op === "sub" ? Math.max(0, old - amount) : amount;
    await tx
      .update(scoinAccounts)
      .set({ balance: next, updatedAt: at })
      .where(eq(scoinAccounts.userId, userId));
    const kind: ScoinKind = op === "add" ? "admin_add" : op === "sub" ? "admin_sub" : "admin_set";
    await addHistory(tx, userId, next - old, next, kind, note, actorId, at);
    return { old, next };
  });
}

/** Начислить всем, у кого есть счёт (ежедневное или еженедельное). Возвращает число счетов. */
export async function accrueScoin(
  db: Db,
  amount: number,
  kind: ScoinKind,
  now = new Date(),
): Promise<number> {
  if (amount <= 0) return 0;
  const at = now.toISOString();
  return db.transaction(async (tx) => {
    const [res] = await tx
      .update(scoinAccounts)
      .set({ balance: sql`${scoinAccounts.balance} + ${amount}`, updatedAt: at });
    await tx.execute(
      sql`INSERT INTO scoin_history (user_id, delta, balance_after, kind, note, actor_id, created_at)
          SELECT user_id, ${amount}, balance, ${kind}, NULL, NULL, ${at} FROM scoin_accounts`,
    );
    return res.affectedRows;
  });
}

export async function setScoinLastGame(db: Db, userIds: string[], now = new Date()): Promise<void> {
  if (!userIds.length) return;
  await db
    .update(scoinAccounts)
    .set({ lastGameAt: now.toISOString() })
    .where(inArray(scoinAccounts.userId, userIds));
}

export async function listScoinAccounts(db: Db): Promise<ScoinAccountRow[]> {
  return db.select().from(scoinAccounts).orderBy(desc(scoinAccounts.balance));
}

export async function listScoinHistory(
  db: Db,
  opts: { userId?: string; limit?: number } = {},
): Promise<ScoinHistoryRow[]> {
  return db
    .select()
    .from(scoinHistory)
    .where(opts.userId ? eq(scoinHistory.userId, opts.userId) : undefined)
    .orderBy(desc(scoinHistory.id))
    .limit(opts.limit ?? 50);
}

/** Сводка игр за период: сколько поставлено и выиграно. */
export async function scoinGameStats(
  db: Db,
  since: Date,
): Promise<{ bets: number; payouts: number; games: number }> {
  const [row] = await db
    .select({
      bets: sql<number>`coalesce(sum(case when ${scoinHistory.kind} = 'bet' then -${scoinHistory.delta} else 0 end), 0)`,
      payouts: sql<number>`coalesce(sum(case when ${scoinHistory.kind} in ('payout', 'refund') then ${scoinHistory.delta} else 0 end), 0)`,
      games: sql<number>`coalesce(sum(case when ${scoinHistory.kind} = 'bet' then 1 else 0 end), 0)`,
    })
    .from(scoinHistory)
    .where(gte(scoinHistory.createdAt, since.toISOString()));
  return { bets: Number(row?.bets ?? 0), payouts: Number(row?.payouts ?? 0), games: Number(row?.games ?? 0) };
}

// ---------------- Столы ----------------

export async function createBlackjackTable(
  db: Db,
  t: { channelId: string; hostId: string; state: string; deadlineAt: string | null; status?: string },
  now = new Date(),
): Promise<number> {
  const at = now.toISOString();
  const [res] = await db.insert(blackjackTables).values({
    channelId: t.channelId,
    hostId: t.hostId,
    status: t.status ?? "waiting",
    state: t.state,
    deadlineAt: t.deadlineAt,
    createdAt: at,
    updatedAt: at,
  });
  return Number(res.insertId);
}

export async function getBlackjackTable(db: Db, id: number): Promise<BlackjackTableRow | null> {
  const [row] = await db.select().from(blackjackTables).where(eq(blackjackTables.id, id)).limit(1);
  return row ?? null;
}

export async function updateBlackjackTable(
  db: Db,
  id: number,
  values: Partial<Pick<BlackjackTableRow, "status" | "state" | "deadlineAt" | "messageId">>,
  now = new Date(),
): Promise<void> {
  await db
    .update(blackjackTables)
    .set({ ...values, updatedAt: now.toISOString() })
    .where(eq(blackjackTables.id, id));
}

/** Незаконченные столы (сбор или игра). */
export async function activeBlackjackTables(db: Db): Promise<BlackjackTableRow[]> {
  return db
    .select()
    .from(blackjackTables)
    .where(inArray(blackjackTables.status, ["waiting", "playing"]));
}

export async function deleteBlackjackTable(db: Db, id: number): Promise<void> {
  await db.delete(blackjackTables).where(and(eq(blackjackTables.id, id)));
}
