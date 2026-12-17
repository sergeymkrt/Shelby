"use server";

import { sanitizeSingleLine } from "@shelby/core";
import { canOpen } from "@shelby/core/site";
import { changePoints, enqueueFamilyBotJob, memberPoints, PointsConflict } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export type PointsResult = { ok: true; message: string } | { ok: false; message: string };

const ACTIONS = { add: "points_added", remove: "points_removed", set: "points_set" } as const;
const signed = (v: number) => (v > 0 ? `+${v}` : String(v));

/**
 * Ручное начисление, списание или установка баланса (как /баллы выдать | снять | установить). expected —
 * баланс, который видел человек: повтор запроса или чужая правка между ними не применится дважды.
 * Причина необязательна (ТЗ, раздел 6). Лог и проверку порога «мало баллов» делает бот.
 */
export async function changeMemberPoints(
  memberId: string,
  op: keyof typeof ACTIONS,
  amountRaw: number,
  reasonRaw: string,
  expected: number,
): Promise<PointsResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  if (!/^\d{15,20}$/.test(memberId) || !(op in ACTIONS)) return { ok: false, message: "Неверный запрос." };
  const amount = Number(amountRaw);
  if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000 || (op !== "set" && amount === 0))
    return { ok: false, message: "Укажите целое число баллов." };
  const db = getDb();
  const profile = await memberPoints(db, memberId, 1);
  if (!profile.hasProfile || profile.points === null)
    return { ok: false, message: "У участника нет личного дела: баллы есть только у членов семьи." };
  const delta = op === "add" ? amount : op === "remove" ? -amount : null;
  if (delta !== null && profile.points + delta < 0)
    return { ok: false, message: `Недостаточно баллов. Текущий баланс: ${profile.points}.` };
  const reason = sanitizeSingleLine(reasonRaw ?? "", 500) || "С сайта";
  let old: number;
  let next: number;
  try {
    [old, next] = await changePoints(db, memberId, viewer.discordId, {
      ...(delta === null ? { balance: amount } : { delta }),
      reason,
      expected,
    });
  } catch (error) {
    if (error instanceof PointsConflict)
      return { ok: false, message: `Баланс уже изменился (сейчас ${error.message}). Проверьте и повторите.` };
    throw error;
  }
  await enqueueFamilyBotJob(db, viewer.discordId, {
    changes: [],
    effects: [],
    logs: [
      {
        category: "points",
        action: ACTIONS[op],
        message: `${old} → ${next} (${signed(next - old)}), причина: ${reason}`,
        user: memberId,
      },
    ],
    points: [{ userId: memberId, old, next }],
  });
  revalidatePath("/famq/bot/rating");
  return { ok: true, message: `Баланс: ${old} → ${next}.` };
}
