"use server";

import {
  checkPsidResult,
  checkPsidRules,
  checkPsidSlot,
  emsCan,
  FORM_MEDIA_KEY,
  PSID_RULES_SCOPE,
  resultOpen,
} from "@shelby/core/site";
import {
  deleteEmsPsidSlot,
  foreignEmsMedia,
  getEmsPsidSlot,
  recordEmsPsidCheck,
  saveEmsNorms,
  saveEmsPsidSlot,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { absenceProfile } from "./absences";
import { getDb } from "./db";
import { canRecordPsid, currentPsidRules, psidPeople, textChannels } from "./psid-checks";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";

export type PsidActionResult = { ok: true; message: string } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

function refresh() {
  revalidatePath("/ems/psid/checks");
  revalidatePath("/ems/psid");
  revalidatePath("/ems/work/actions");
}

async function curator() {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a) return null;
  const ok = emsCan(
    a,
    { permission: "configure", object: "checks", department: "PSID" },
    await getGrants(),
  ).allowed;
  return ok ? { viewer, me } : null;
}

/** Добавить (id не задан) или изменить проверку в графике: куратор PSID. */
export async function savePsidSlot(id: number | null, raw: unknown): Promise<PsidActionResult> {
  const c = await curator();
  if (!c) return fail("График правит куратор PSID.");
  const [{ rules }, people] = await Promise.all([currentPsidRules(), psidPeople()]);
  const draft = checkPsidSlot(raw, rules, new Set(people.psid.map((p) => p.discordId)));
  if (typeof draft === "string") return fail(draft);
  const name = people.psid.find((p) => p.discordId === draft.responsibleId)!.name;
  const res = await saveEmsPsidSlot(getDb(), {
    id: id ?? undefined,
    draft,
    responsibleName: name,
    actorId: c.me,
  });
  if (res === "missing") return fail("Проверку уже убрали. Обновите страницу.");
  if (res === "same") return fail("Ничего не изменилось.");
  await writeEmsAudit(getDb(), {
    actorId: c.me,
    action: id ? "psid.slot.update" : "psid.slot.create",
    objectType: "psid_slot",
    objectId: String(res.id),
    newValue: draft,
    summary: `Проверка PSID: ${res.faction}, ответственный ${name}`,
  });
  refresh();
  return {
    ok: true,
    message: id
      ? "Изменено. Ответственному придёт уведомление."
      : "Добавлено. Ответственному придёт уведомление.",
  };
}

/** Убрать проверку из графика: куратор PSID. */
export async function deletePsidSlot(id: number): Promise<PsidActionResult> {
  const c = await curator();
  if (!c) return fail("График правит куратор PSID.");
  const res = await deleteEmsPsidSlot(getDb(), { id, actorId: c.me });
  if (res === "missing") return fail("Проверку уже убрали.");
  await writeEmsAudit(getDb(), {
    actorId: c.me,
    action: "psid.slot.delete",
    objectType: "psid_slot",
    objectId: String(id),
    summary: `Проверка PSID убрана: ${res.faction}`,
  });
  refresh();
  return { ok: true, message: "Проверка убрана из графика." };
}

/** Отметить результат раза: ответственный, HighStaff и куратор PSID, ACD — с начала и до 14 дней после. */
export async function recordPsidCheck(slotId: number, at: number, raw: unknown): Promise<PsidActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите на сайт.");
  if (!Number.isInteger(slotId) || !Number.isInteger(at)) return fail("Обновите страницу.");
  const db = getDb();
  const slot = await getEmsPsidSlot(db, slotId);
  if (!slot) return fail("Проверка не найдена.");
  if (!(await canRecordPsid(viewer, slot.responsibleId)))
    return fail("Отмечает ответственный, HighStaff или куратор PSID.");
  const when = new Date(at);
  if (!resultOpen(when)) return fail("Отметить можно с начала проверки и до 14 дней после.");
  const people = await psidPeople();
  const r = checkPsidResult(raw, new Set(people.employees.map((e) => e.discordId)), FORM_MEDIA_KEY);
  if (typeof r === "string") return fail(r);
  if ((await foreignEmsMedia(db, me, r.evidence.files)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const names = new Map(people.employees.map((e) => [e.discordId, e.name]));
  const profile = await absenceProfile(viewer);
  const res = await recordEmsPsidCheck(db, {
    slotId,
    at: when,
    conducted: r.conducted,
    participants: r.participants.map((id) => ({ id, name: names.get(id) ?? id })),
    evidence: JSON.stringify(r.evidence),
    comment: r.comment,
    authorId: me,
    authorName: profile?.subjectName ?? me,
  });
  if (res === "missing") return fail("Такой проверки в графике не было.");
  if (res === "exists") return fail("Результат уже отмечен.");
  refresh();
  return { ok: true, message: "Результат записан." };
}

/** Настройки графика (Ж4): фракции, канал PSID, упоминание роли, напоминание, пояснение. */
export async function savePsidRules(
  base: unknown,
  raw: unknown,
): Promise<PsidActionResult & { version?: number }> {
  const c = await curator();
  if (!c) return fail("Настройки правит куратор PSID.");
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkPsidRules(raw);
  if (typeof rules === "string") return fail(rules);
  // Канал меняют в «Discord»: прежний, даже удалённый, сохранить правила не мешает.
  const kept = rules.channelId === (await currentPsidRules()).rules.channelId;
  if (rules.channelId && !kept && !(await textChannels()).some((ch) => ch.channelId === rules.channelId))
    return fail("Выберите канал из списка.");
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: PSID_RULES_SCOPE,
    base,
    data: JSON.stringify(rules),
    authorId: c.me,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: c.me,
    action: "norms.save",
    objectType: "norms",
    objectId: "psid-checks",
    newValue: rules,
    summary: `Проверки PSID: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}
