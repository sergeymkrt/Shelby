"use server";

import {
  ABSENCE_KIND_TITLE,
  ABSENCE_LIMITS,
  ABSENCE_RULES_SCOPE,
  type AbsenceKind,
  checkAbsenceDraft,
  checkAbsenceRules,
  checkExtension,
  emsCan,
  FORM_MEDIA_KEY,
  isLongBreak,
  isStagedRoute,
  parseMskLocal,
} from "@shelby/core/site";
import {
  adminChangeEmsAbsence,
  cancelEmsAbsence,
  createEmsAbsence,
  decideEmsAbsence,
  decideEmsExtension,
  endEmsAbsence,
  extendEmsAbsence,
  foreignEmsMedia,
  getEmsAbsence,
  revokeEmsAbsence,
  saveEmsNorms,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import {
  absenceAccess,
  absenceProfile,
  absenceReviewers,
  absenceRights,
  absenceRouteOf,
  currentAbsenceRules,
} from "./absences";
import { getDb } from "./db";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";

export type AbsenceResult = { ok: true; message: string; id?: number } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });
const kindTitle = (k: string) => ABSENCE_KIND_TITLE[k as AbsenceKind] ?? k;
const OVERLAP = "Пересекается с другим вашим отсутствием.";

function refresh(id?: number) {
  revalidatePath("/ems/work/absences", "layout");
  revalidatePath("/ems/me/absences");
  revalidatePath("/ems/work/actions");
  if (id) revalidatePath(`/ems/work/absences/${id}`);
}

const comment = (c: unknown): string | null => {
  const s = typeof c === "string" ? c.trim() : "";
  return s ? s.slice(0, ABSENCE_LIMITS.comment) : null;
};

/** Подать перерыв (короче часа действует сразу) или отпуск (на рассмотрение). */
export async function createAbsence(raw: unknown): Promise<AbsenceResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const actor = viewer.actor;
  if (!me || !actor?.employee) return fail("Только для сотрудников EMS.");
  if (!emsCan(actor, { permission: "create", object: "absences", subjectId: me }, await getGrants()).allowed)
    return fail("Подать отсутствие вы не можете.");
  const { rules } = await currentAbsenceRules();
  const draft = checkAbsenceDraft(raw, rules, FORM_MEDIA_KEY);
  if (typeof draft === "string") return fail(draft);
  const db = getDb();
  if ((await foreignEmsMedia(db, me, draft.files)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const profile = await absenceProfile(viewer);
  if (!profile) return fail("Обновите страницу.");
  const immediate = draft.kind === "break" && !isLongBreak(draft);
  const reviewers = immediate ? [] : await absenceReviewers({ ...profile, kind: draft.kind });
  const row = await createEmsAbsence(db, {
    ...profile,
    kind: draft.kind,
    startsAt: draft.startsAt,
    endsAt: draft.endsAt,
    reason: draft.reason,
    evidence: JSON.stringify({ files: draft.files, links: [] }),
    immediate,
    noCurator: draft.kind !== "break" && (await absenceRouteOf(profile)).noCurator,
    reviewers,
    kindTitle: kindTitle(draft.kind),
  });
  if (row === "overlap") return fail(OVERLAP);
  refresh(row.id);
  return {
    ok: true,
    message: immediate ? `Перерыв №${row.id} начат.` : `Заявка №${row.id} отправлена на рассмотрение.`,
    id: row.id,
  };
}

/** Решение: одобрить (у отпуска HighStaff — своё согласование) или отклонить с причиной. */
export async function decideAbsence(id: number, approve: boolean, raw: unknown): Promise<AbsenceResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const a = await getEmsAbsence(db, id);
  if (!a) return fail("Отсутствие не найдено.");
  const access = await absenceAccess(viewer, a);
  if (!(approve ? access.decide : access.reject)) return fail("Решение по этому отсутствию вам недоступно.");
  const text = comment(raw);
  if (!approve && !text) return fail("Напишите причину отказа.");
  const staged = approve && isStagedRoute(access.route);
  const next = staged && access.slot ? access.route[access.route.indexOf(access.slot) + 1] : undefined;
  const r = await decideEmsAbsence(db, {
    id,
    actorId: me,
    approve,
    comment: text,
    slot: staged ? access.slot : null,
    route: staged ? access.route : [],
    nextReviewers: next ? await absenceReviewers(a, next) : [],
    kindTitle: kindTitle(a.kind),
  });
  if (!r.ok)
    return fail(
      r.error === "overlap"
        ? "Период пересекается с другим отсутствием сотрудника."
        : r.error === "slot"
          ? "Сейчас очередь другого согласующего или ваше согласование уже учтено."
          : "Статус уже изменился. Обновите страницу.",
    );
  refresh(id);
  return {
    ok: true,
    message: !approve ? "Отклонено." : r.done ? "Одобрено." : "Согласовано — ждёт следующего этапа.",
  };
}

/** Старший отменяет одобренный отпуск с причиной (№90). */
export async function revokeAbsence(id: number, raw: unknown): Promise<AbsenceResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const a = await getEmsAbsence(db, id);
  if (!a) return fail("Отсутствие не найдено.");
  if (!(await absenceAccess(viewer, a)).revoke) return fail("Отменить этот отпуск вы не можете.");
  const text = comment(raw);
  if (!text) return fail("Напишите причину отмены.");
  const r = await revokeEmsAbsence(db, { id, actorId: me, comment: text, kindTitle: kindTitle(a.kind) });
  if (r === "status") return fail("Отпуск уже закончился или его статус изменился. Обновите страницу.");
  refresh(id);
  revalidatePath("/calendar");
  return { ok: true, message: "Отпуск отменён." };
}

/** Своё: отменить заявку или ещё не начавшееся. */
export async function cancelAbsence(id: number): Promise<AbsenceResult> {
  const me = (await getViewer()).discordId;
  if (!me) return fail("Войдите через Discord.");
  const r = await cancelEmsAbsence(getDb(), { id, subjectId: me });
  if (typeof r === "string") return fail("Отменить нельзя: уже началось или закрыто.");
  refresh(id);
  return { ok: true, message: "Отменено." };
}

/** Своё: завершить досрочно (вернулся раньше). */
export async function endAbsence(id: number): Promise<AbsenceResult> {
  const me = (await getViewer()).discordId;
  if (!me) return fail("Войдите через Discord.");
  const r = await endEmsAbsence(getDb(), { id, subjectId: me });
  if (typeof r === "string") return fail("Завершить можно только то, что идёт сейчас.");
  refresh(id);
  return { ok: true, message: "Завершено. С возвращением!" };
}

/** Своё: продлить — перерыв короче часа сразу, остальное — запрос на рассмотрение. */
export async function extendAbsence(id: number, endsAt: unknown): Promise<AbsenceResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const a = await getEmsAbsence(db, id);
  if (!a || a.subjectId !== me) return fail("Отсутствие не найдено.");
  if (a.pendingEndsAt) return fail("Продление уже на рассмотрении.");
  const { rules } = await currentAbsenceRules();
  const newEnd = parseMskLocal(endsAt);
  const err = checkExtension(a, newEnd, rules);
  if (err) return fail(err);
  const now = a.kind === "break" && !isLongBreak({ ...a, endsAt: newEnd! });
  const reviewers = now ? [] : await absenceReviewers(a, "last");
  const r = await extendEmsAbsence(db, {
    id,
    subjectId: me,
    endsAt: newEnd!,
    reviewers,
    kindTitle: kindTitle(a.kind),
  });
  if (r === "overlap") return fail(OVERLAP);
  if (typeof r === "string") return fail("Продлить нельзя: статус изменился.");
  refresh(id);
  return { ok: true, message: now ? "Перерыв продлён." : "Запрос на продление отправлен." };
}

/** Техадминистратор: новое окончание (МСК) или отмена чужого и своего отсутствия (№88). */
async function adminChange(id: number, endsAt: Date | null): Promise<AbsenceResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !viewer.access.admin) return fail("Только для техадминистратора.");
  const db = getDb();
  const a = await getEmsAbsence(db, id);
  if (!a) return fail("Отсутствие не найдено.");
  if (endsAt && endsAt.getTime() <= a.startsAt.getTime()) return fail("Окончание должно быть позже начала.");
  const r = await adminChangeEmsAbsence(db, { id, actorId: me, endsAt, kindTitle: kindTitle(a.kind) });
  if (r === "overlap") return fail("Пересекается с другим отсутствием сотрудника.");
  if (typeof r === "string") return fail("Статус уже изменился. Обновите страницу.");
  refresh(id);
  revalidatePath("/calendar");
  return { ok: true, message: endsAt ? "Окончание изменено." : "Отменено." };
}

export async function adminCancelAbsence(id: number): Promise<AbsenceResult> {
  return adminChange(id, null);
}

export async function adminSetAbsenceEnd(id: number, endsAt: unknown): Promise<AbsenceResult> {
  const at = parseMskLocal(endsAt);
  return at ? adminChange(id, at) : fail("Укажите окончание.");
}

/** Решение по продлению отпуска. */
export async function decideExtension(id: number, approve: boolean, raw: unknown): Promise<AbsenceResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const a = await getEmsAbsence(db, id);
  if (!a) return fail("Отсутствие не найдено.");
  // Продление решает любой, кто может рассматривать такое отсутствие (последний этап, одно решение).
  const access = await absenceAccess(viewer, a);
  if (!access.reject) return fail("Решение по продлению вам недоступно.");
  const text = comment(raw);
  if (!approve && !text) return fail("Напишите причину отказа.");
  const r = await decideEmsExtension(db, {
    id,
    actorId: me,
    approve,
    comment: text,
    kindTitle: kindTitle(a.kind),
  });
  if (r === "overlap") return fail("Продление пересекается с другим отсутствием сотрудника.");
  if (typeof r === "string") return fail("Продления на рассмотрении уже нет. Обновите страницу.");
  refresh(id);
  return { ok: true, message: approve ? "Продление одобрено." : "Продление отклонено." };
}

/** Настройки отсутствий (Ж4): варианты перерыва и лимиты. */
export async function saveAbsenceRules(
  base: unknown,
  raw: unknown,
): Promise<AbsenceResult & { version?: number }> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !(await absenceRights(viewer)).configure) return fail("Настройки отсутствий меняют CD/DCD.");
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkAbsenceRules(raw);
  if (typeof rules === "string") return fail(rules);
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: ABSENCE_RULES_SCOPE,
    base,
    data: JSON.stringify(rules),
    authorId: me,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "norms.save",
    objectType: "norms",
    objectId: "absences",
    newValue: rules,
    summary: `Настройки отсутствий: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}
