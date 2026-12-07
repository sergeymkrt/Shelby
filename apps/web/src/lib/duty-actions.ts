"use server";

import {
  checkDutyFix,
  checkDutyRules,
  checkDutyStart,
  DUTY_RULES_SCOPE,
  dutyTitle,
  emsCan,
  isIntern,
} from "@shelby/core/site";
import {
  endEmsDuty,
  fixEmsDuty,
  getEmsDuty,
  saveEmsNorms,
  startEmsDuty,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { absenceProfile } from "./absences";
import { getDb } from "./db";
import { canFixDuty } from "./duty";
import { formatMsk } from "./format";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";

export type DutyActionResult = { ok: true; message: string } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

function refresh() {
  revalidatePath("/ems/work/duty");
  revalidatePath("/ems/home");
}

/** Начать своё дежурство: больница и тип. */
export async function startDuty(raw: unknown): Promise<DutyActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a?.employee) return fail("Только для сотрудников EMS.");
  if (!emsCan(a, { permission: "create", object: "duty", subjectId: me }, await getGrants()).allowed)
    return fail("Отмечать дежурства вы не можете.");
  const draft = checkDutyStart(raw);
  if (typeof draft === "string") return fail(draft);
  if (draft.kind === "fa" && isIntern(a)) return fail("Интерн не дежурит на ПМП: выберите больницу.");
  const profile = await absenceProfile(viewer);
  if (!profile) return fail("Обновите страницу.");
  const res = await startEmsDuty(getDb(), {
    userId: me,
    userName: profile.subjectName,
    department: profile.department,
    hospital: draft.hospital,
    kind: draft.kind,
  });
  if (res === "open") return fail("У вас уже идёт дежурство: сначала завершите его.");
  refresh();
  return { ok: true, message: `Дежурство началось: ${dutyTitle(draft)}.` };
}

/** Завершить своё идущее дежурство. */
export async function endDuty(): Promise<DutyActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите на сайт.");
  const res = await endEmsDuty(getDb(), me);
  if (res === "none") return fail("Идущего дежурства нет.");
  refresh();
  return { ok: true, message: "Дежурство завершено." };
}

/** Исправить время (HAD, HighStaff отдела сотрудника): с причиной, в журнал. */
export async function fixDuty(id: number, raw: unknown): Promise<DutyActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !Number.isInteger(id)) return fail("Обновите страницу.");
  const db = getDb();
  const d = await getEmsDuty(db, id);
  if (!d) return fail("Дежурство не найдено.");
  if (!(await canFixDuty(viewer, d)))
    return fail(
      d.userId === me ? "Своё дежурство исправляет другой человек." : "Исправляют HAD и HighStaff отдела.",
    );
  const fix = checkDutyFix(raw);
  if (typeof fix === "string") return fail(fix);
  const profile = await absenceProfile(viewer);
  const res = await fixEmsDuty(db, { id, ...fix, actorId: me, actorName: profile?.subjectName ?? me });
  if (res === "missing") return fail("Дежурство не найдено.");
  if (res === "overlap") return fail("Накладывается на другое дежурство этого сотрудника.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "duty.fix",
    objectType: "duty",
    objectId: String(id),
    oldValue: { startedAt: d.startedAt, endedAt: d.endedAt },
    newValue: { startedAt: fix.startedAt, endedAt: fix.endedAt },
    summary: `Дежурство ${d.userName} (${dutyTitle(d)}): ${formatMsk(fix.startedAt)} – ${formatMsk(fix.endedAt)}. ${fix.reason}`,
  });
  refresh();
  return { ok: true, message: "Время исправлено, сотрудник получит уведомление." };
}

/** Настройки дежурств (Ж4): через сколько часов закрывать забытое, пояснение. */
export async function saveDutyRules(base: unknown, raw: unknown): Promise<DutyActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a) return fail("Обновите страницу.");
  if (!emsCan(a, { permission: "configure", object: "duty" }, await getGrants()).allowed)
    return fail("Настройки дежурств правят CD/DCD.");
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkDutyRules(raw);
  if (typeof rules === "string") return fail(rules);
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: DUTY_RULES_SCOPE,
    base,
    data: JSON.stringify(rules),
    authorId: me,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "norms.save",
    objectType: "norms",
    objectId: "duty",
    newValue: rules,
    summary: `Дежурства: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.` };
}
