"use server";

import { formatScoin, parseBlackjack, Setting } from "@shelby/core";
import { canOpen } from "@shelby/core/site";
import { adminScoin, enqueueFamilyBotJob, getSetting } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";
import { getViewer } from "./viewer";

export type ScoinResult = { ok: boolean; message: string };

const MAX = 100_000_000;
const OPS = { add: "выдано", sub: "списано", set: "установлен баланс" } as const;

/** Выдать, списать или установить баланс SCoin. Только на сайте: команд в Discord для этого нет (ТЗ, раздел 10). */
export async function changeScoinBalance(
  userId: string,
  op: keyof typeof OPS,
  amountRaw: string,
  noteRaw: string,
): Promise<ScoinResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  if (!(op in OPS)) return { ok: false, message: "Неизвестная операция." };
  if (!/^\d{15,20}$/.test(userId)) return { ok: false, message: "Выберите участника." };
  const amount = Number(amountRaw.replace(/\s/g, ""));
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX || (op !== "set" && amount === 0))
    return {
      ok: false,
      message: `Сумма — целое число${op === "set" ? " от 0" : " от 1"} до ${MAX.toLocaleString("ru-RU")}.`,
    };
  const note = noteRaw.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!note) return { ok: false, message: "Укажите причину." };
  const ctx = await loadFamilyCheckContext();
  if (!ctx.members.has(userId)) return { ok: false, message: "Участник не найден на сервере семьи." };
  const db = getDb();
  const start = parseBlackjack(await getSetting(db, Setting.BLACKJACK)).start_balance;
  const { old, next } = await adminScoin(db, userId, op, amount, viewer.discordId, note, start);
  await enqueueFamilyBotJob(db, viewer.discordId, {
    changes: [],
    effects: [],
    logs: [
      {
        category: "games",
        action: "scoin_changed",
        user: userId,
        message: `<@${userId}>: ${OPS[op]} ${op === "set" ? formatScoin(amount) : formatScoin(amount)}, баланс ${old} → ${next}. Причина: ${note}`,
      },
    ],
  });
  revalidatePath("/famq/bot/fun");
  return { ok: true, message: `Готово: было ${formatScoin(old)}, стало ${formatScoin(next)}.` };
}
