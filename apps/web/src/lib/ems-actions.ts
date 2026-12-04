import "server-only";
import { type ActionWeek, isLeadership } from "@shelby/core/site";
import { getEmsMemberNames, listEmsActions } from "@shelby/db/site";
import { getDb } from "./db";
import type { Viewer } from "./viewer";

/** Чужой журнал смотрят руководство и техадминистратор; свой — каждый сотрудник. */
export const canSeeActionsOf = (viewer: Viewer, discordId: string): boolean =>
  viewer.discordId === discordId || !!viewer.actor?.admin || (!!viewer.actor && isLeadership(viewer.actor));

/** Действия человека за неделю и имена тех, кто отменял решения. */
export async function actionsOfWeek(discordId: string, week: ActionWeek) {
  const db = getDb();
  const rows = await listEmsActions(db, discordId, { from: week.start, to: week.end });
  const ids = rows.flatMap((r) => (r.cancelledBy ? [r.cancelledBy] : []));
  const names = ids.length ? await getEmsMemberNames(db, ids) : new Map<string, string>();
  return { rows, names };
}
