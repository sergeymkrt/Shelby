"use server";

import { decisionTone, checkAuditUrl, EMS_RANK, isEmsRank, isIntern } from "@shelby/core/site";
import { getEmsMember, notify, setEmsRank } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { actorOf } from "./forms";
import { canAssignRank } from "./ranks";
import { getViewer } from "./viewer";

export type RankResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Выдать ранг (у человека его ещё нет) или сменить (после кадрового аудита — ссылка обязательна).
 * expectedFrom — ранг, который видел тот, кто меняет: если его уже поменял другой — отказ.
 * Ранг меняется только так: одобрение отчёта ранг не меняет (§9.2).
 */
export async function setRank(
  discordId: string,
  rank: unknown,
  expectedFrom: number | null,
  auditUrl: unknown,
): Promise<RankResult> {
  const viewer = await getViewer();
  if (!viewer.discordId) return { ok: false, message: "Войдите через Discord." };
  if (!/^\d{1,20}$/.test(discordId)) return { ok: false, message: "Нет такого сотрудника." };
  const to = typeof rank === "string" ? Number(rank) : rank;
  if (!isEmsRank(to)) return { ok: false, message: `Ранг — от ${EMS_RANK.min} до ${EMS_RANK.max}.` };

  const subject = await actorOf(discordId);
  if (!subject?.employee) return { ok: false, message: "Это не сотрудник EMS." };
  if (!(await canAssignRank(viewer, subject)))
    return {
      ok: false,
      message:
        discordId === viewer.discordId
          ? "Свой ранг меняет другой человек."
          : "Ранг этому сотруднику выдают HighStaff его отдела и руководство.",
    };

  const raw = typeof auditUrl === "string" ? auditUrl.trim() : "";
  const url = raw ? checkAuditUrl(raw) : null;
  if (raw && !url) return { ok: false, message: "Ссылка на кадровый аудит — адрес вида https://…" };
  if (expectedFrom !== null && !url)
    return { ok: false, message: "Укажите ссылку на сообщение кадрового аудита о повышении." };

  const member = await getEmsMember(getDb(), discordId);
  const subjectName =
    [member?.firstName, member?.lastName].filter(Boolean).join(" ") ||
    member?.serverNick ||
    member?.globalName ||
    member?.username ||
    null;
  const r = await setEmsRank(
    getDb(),
    {
      discordId,
      rank: to,
      expectedFrom,
      auditUrl: url,
      subjectName,
      department: [...subject.departments][0] ?? "",
    },
    viewer.discordId,
  );
  if (!r.ok)
    return {
      ok: false,
      message:
        r.reason === "same"
          ? "У сотрудника уже этот ранг."
          : r.reason === "daily"
            ? "Сегодня сотрудника уже повышали: следующее повышение — после 00:00 МСК."
            : "Ранг только что поменял кто-то другой: обновите страницу.",
    };

  await notify(getDb(), {
    recipients: [discordId],
    category: "promotions",
    group: "mine_staff",
    tone: expectedFrom === null ? null : decisionTone(to > expectedFrom),
    title: expectedFrom === null ? `Вам выдан ранг ${to}` : `Ваш ранг: ${expectedFrom} → ${to}`,
    body: expectedFrom === null ? "Ранг выставлен на сайте." : "Ранг изменён после кадрового аудита.",
    link: "/ems/me/rank",
  });
  revalidatePath("/ems/work/personnel");
  revalidatePath("/ems/me/rank");
  revalidatePath("/profile");
  revalidatePath("/ems/work/actions");
  const done = expectedFrom === null ? `Выдан ранг ${to}.` : `Ранг ${expectedFrom} → ${to}.`;
  const toPm = isIntern(subject) && to >= EMS_RANK.internMax;
  return {
    ok: true,
    message: toPm ? `${done} Теперь переведите в PM: команда — во вкладке «Ждут действий».` : done,
  };
}
