"use server";

import { checkQualificationGrant, checkQualificationRevoke } from "@shelby/core/site";
import {
  getEmsQualification,
  grantEmsQualification,
  revokeEmsQualification,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { employeeOptions } from "./punishments";
import { canManageQualification } from "./qualifications";
import { getViewer } from "./viewer";

export type QualificationActionResult = { ok: true; message: string } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

/** Выдать «Терапевта»: куратор PSID и CD/DCD, не себе. */
export async function grantTherapist(raw: unknown): Promise<QualificationActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите на сайт.");
  const people = await employeeOptions();
  const g = checkQualificationGrant(raw, new Set(people.map((p) => p.discordId)));
  if (typeof g === "string") return fail(g);
  if (!(await canManageQualification(viewer, g.userId, "assign")))
    return fail(
      g.userId === me ? "Себе квалификацию выдаёт другой человек." : "Выдают куратор PSID и CD/DCD.",
    );
  const name = people.find((p) => p.discordId === g.userId)!.name;
  const db = getDb();
  const res = await grantEmsQualification(db, {
    qualification: "therapist",
    userId: g.userId,
    userName: name,
    link: g.link,
    comment: g.comment,
    actorId: me,
  });
  if (res === "active") return fail(`${name} уже терапевт.`);
  await writeEmsAudit(db, {
    actorId: me,
    action: "qualification.grant",
    objectType: "qualification",
    objectId: String(res.id),
    newValue: { qualification: "therapist", userId: g.userId, link: g.link },
    summary: `«Терапевт» выдан: ${name}${g.comment ? `. ${g.comment}` : ""}`,
  });
  revalidatePath("/ems/work/therapist");
  return { ok: true, message: `${name} — терапевт. Роль в Discord выдайте вручную, если её нет.` };
}

/** Отозвать «Терапевта» с причиной: куратор PSID и CD/DCD, не у себя. */
export async function revokeTherapist(id: number, raw: unknown): Promise<QualificationActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !Number.isInteger(id)) return fail("Обновите страницу.");
  const db = getDb();
  const q = await getEmsQualification(db, id);
  if (!q?.activeUserId) return fail("Квалификация уже отозвана.");
  if (!(await canManageQualification(viewer, q.userId, "revoke")))
    return fail(
      q.userId === me ? "Свою квалификацию отзывает другой человек." : "Отзывают куратор PSID и CD/DCD.",
    );
  const r = checkQualificationRevoke(raw);
  if (typeof r === "string") return fail(r);
  const res = await revokeEmsQualification(db, { id, actorId: me, reason: r.reason });
  if (res === "missing") return fail("Квалификация уже отозвана.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "qualification.revoke",
    objectType: "qualification",
    objectId: String(id),
    summary: `«Терапевт» отозван: ${q.userName}. ${r.reason}`,
  });
  revalidatePath("/ems/work/therapist");
  return { ok: true, message: "Квалификация отозвана. Роль в Discord снимите вручную." };
}
