/** Панели «роли за реакцию»: панель (текст, режим, где опубликована) и её роли (database/reactionroles.py). */
import { asc, count, eq } from "drizzle-orm";
import type { Db } from "../client";
import { nowIso, upsertSet } from "../helpers";
import { reactionRoleItems as items, reactionRolePanels as panels } from "../schema";

export type RrPanelRow = typeof panels.$inferSelect;
export type RrItemRow = typeof items.$inferSelect;

export async function addRrPanel(
  db: Db,
  title: string,
  description: string | null,
  mode: string,
  createdBy: string,
): Promise<number> {
  const [result] = await db
    .insert(panels)
    .values({ title, description, mode, createdBy, createdAt: nowIso() })
    .$returningId();
  return result!.id;
}

export async function getRrPanel(db: Db, panelId: number): Promise<RrPanelRow | null> {
  const [row] = await db.select().from(panels).where(eq(panels.id, panelId)).limit(1);
  return row ?? null;
}

export async function getRrPanelByMessage(db: Db, messageId: string): Promise<RrPanelRow | null> {
  const [row] = await db.select().from(panels).where(eq(panels.messageId, messageId)).limit(1);
  return row ?? null;
}

export async function listRrPanels(db: Db): Promise<RrPanelRow[]> {
  return db.select().from(panels).orderBy(asc(panels.id));
}

export async function updateRrPanel(
  db: Db,
  panelId: number,
  values: Partial<typeof panels.$inferInsert>,
): Promise<void> {
  await db.update(panels).set(values).where(eq(panels.id, panelId));
}

export async function deleteRrPanel(db: Db, panelId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(items).where(eq(items.panelId, panelId));
    await tx.delete(panels).where(eq(panels.id, panelId));
  });
}

export async function listRrItems(db: Db, panelId: number): Promise<RrItemRow[]> {
  return db
    .select()
    .from(items)
    .where(eq(items.panelId, panelId))
    .orderBy(asc(items.position), asc(items.id));
}

/** Добавляет роль в панель или обновляет эмодзи и подпись, если роль уже есть. */
export async function addRrItem(
  db: Db,
  panelId: number,
  roleId: string,
  emoji: string | null,
  label: string | null,
): Promise<void> {
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(items).where(eq(items.panelId, panelId));
  await db
    .insert(items)
    .values({ panelId, roleId, emoji, label, position: Number(n) })
    .onDuplicateKeyUpdate(upsertSet(items, ["emoji", "label"]));
}

export async function deleteRrItem(db: Db, itemId: number): Promise<void> {
  await db.delete(items).where(eq(items.id, itemId));
}
