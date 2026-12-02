/** Задачи (database/tasks.py старого бота). */
import { dumpsPy } from "@shelby/core";
import { and, asc, eq, gte, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso } from "../helpers";
import { tasks } from "../schema";

export type TaskRow = typeof tasks.$inferSelect;

/**
 * Исполнитель — человек или роли. Несколько ролей хранятся JSON-массивом в assignee_role_ids,
 * первая из них ещё и в assignee_role_id (так было до выбора нескольких ролей).
 */
export async function addTask(
  db: Db,
  task: {
    title: string;
    description: string | null;
    priority: number;
    authorId: string;
    assigneeRoleIds: string[];
    assigneeUserId: string | null;
  },
): Promise<number> {
  const roleIds = task.assigneeRoleIds;
  const [result] = await db
    .insert(tasks)
    .values({
      title: task.title,
      description: task.description,
      priority: task.priority,
      authorId: task.authorId,
      assigneeRoleId: roleIds[0] ?? null,
      assigneeRoleIds: roleIds.length > 0 ? dumpsPy(roleIds.map((id) => BigInt(id))) : null,
      assigneeUserId: task.assigneeUserId,
      status: "OPEN",
      createdAt: nowIso(),
    })
    .$returningId();
  return result!.id;
}

export async function getTask(db: Db, taskId: number): Promise<TaskRow | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  return row ?? null;
}

export async function setTaskMessage(db: Db, taskId: number, channelId: string, messageId: string) {
  await db.update(tasks).set({ channelId, messageId }).where(eq(tasks.id, taskId));
}

/** Удаляет задачу. false, если её уже нет (удалили параллельно). */
export async function deleteTask(db: Db, taskId: number): Promise<boolean> {
  const [result] = await db.delete(tasks).where(eq(tasks.id, taskId));
  return result.affectedRows > 0;
}

export async function getTaskByThread(db: Db, threadId: string): Promise<TaskRow | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.channelId, threadId)).limit(1);
  return row ?? null;
}

/** Берёт задачу в работу. Условный UPDATE: из двух одновременных нажатий проходит одно. */
export async function takeTask(db: Db, taskId: number, userId: string, at?: string): Promise<boolean> {
  const [result] = await db
    .update(tasks)
    .set({ status: "IN_PROGRESS", takenBy: userId, takenAt: at ?? nowIso() })
    .where(and(eq(tasks.id, taskId), eq(tasks.status, "OPEN"), isNull(tasks.takenBy)));
  return result.affectedRows > 0;
}

/** Завершает задачу. Получится только у того, кто её взял, и только один раз. */
export async function completeTask(db: Db, taskId: number, userId: string, at?: string): Promise<boolean> {
  const [result] = await db
    .update(tasks)
    .set({ status: "DONE", completedAt: at ?? nowIso() })
    .where(and(eq(tasks.id, taskId), eq(tasks.status, "IN_PROGRESS"), eq(tasks.takenBy, userId)));
  return result.affectedRows > 0;
}

export interface TaskStat {
  userId: string;
  taken: number;
  completed: number;
  inProgress: number;
}

/**
 * По каждому исполнителю: взято и выполнено с момента since (ISO), сейчас в работе.
 * Отсортировано по выполненным, затем по взятым.
 */
export async function taskStats(db: Db, since: string): Promise<TaskStat[]> {
  const rows = await db
    .select({
      userId: tasks.takenBy,
      taken: sql<string | null>`sum(case when ${tasks.takenAt} >= ${since} then 1 else 0 end)`,
      completed: sql<
        string | null
      >`sum(case when ${tasks.status} = 'DONE' and ${tasks.completedAt} >= ${since} then 1 else 0 end)`,
      inProgress: sql<string | null>`sum(case when ${tasks.status} = 'IN_PROGRESS' then 1 else 0 end)`,
    })
    .from(tasks)
    .where(
      and(
        isNotNull(tasks.takenBy),
        or(gte(tasks.takenAt, since), gte(tasks.completedAt, since), eq(tasks.status, "IN_PROGRESS")),
      ),
    )
    .groupBy(tasks.takenBy);
  const stats = rows.map((r) => ({
    userId: r.userId!,
    taken: Number(r.taken ?? 0),
    completed: Number(r.completed ?? 0),
    inProgress: Number(r.inProgress ?? 0),
  }));
  return stats.sort(
    (a, b) =>
      b.completed - a.completed ||
      b.taken - a.taken ||
      (BigInt(a.userId) < BigInt(b.userId) ? -1 : BigInt(a.userId) > BigInt(b.userId) ? 1 : 0),
  );
}

/** Незавершённые задачи человека: взятые им в работу и назначенные лично ему. */
export async function unfinishedTasksOf(db: Db, userId: string): Promise<TaskRow[]> {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        ne(tasks.status, "DONE"),
        or(
          and(eq(tasks.status, "IN_PROGRESS"), eq(tasks.takenBy, userId)),
          and(eq(tasks.status, "OPEN"), eq(tasks.assigneeUserId, userId)),
        ),
      ),
    )
    .orderBy(asc(tasks.priority), asc(tasks.id));
}
