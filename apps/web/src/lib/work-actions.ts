"use server";

import {
  checkBriefingDraft,
  checkWorkAnswer,
  checkWorkRequestDraft,
  checkWorkRules,
  emsCan,
  FORM_MEDIA_KEY,
  WORK_LIMITS,
  WORK_RULES_SCOPE,
  workDueAt,
} from "@shelby/core/site";
import {
  answerEmsWorkRequest,
  cancelEmsWorkRequest,
  createEmsBriefingReport,
  createEmsWorkRequest,
  decideEmsWorkReport,
  foreignEmsMedia,
  getEmsWorkReport,
  getEmsWorkRequest,
  saveEmsNorms,
  takeEmsWorkReport,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { formatMsk } from "./format";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";
import {
  canRequestFrom,
  currentWorkRules,
  workAuthor,
  workEmployees,
  workPeriod,
  workReportAccess,
  workRequestAccess,
  workRights,
} from "./work";

export type WorkResult = { ok: true; message: string; id?: number } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

function refresh(id?: number) {
  revalidatePath("/ems/work/control", "layout");
  revalidatePath("/ems/me/work");
  revalidatePath("/ems/work/actions");
  if (id) revalidatePath(`/ems/work/control/${id}`);
}

const comment = (c: unknown): string | null => {
  const s = typeof c === "string" ? c.trim() : "";
  return s ? s.slice(0, WORK_LIMITS.comment) : null;
};

async function employee() {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const actor = viewer.actor;
  if (!me || !actor?.employee) return null;
  return { viewer, me, actor };
}

/** Отчёт после брифинга: организатор — сотрудник из списка, сверка по ID. */
export async function submitBriefing(raw: unknown): Promise<WorkResult> {
  const e = await employee();
  if (!e) return fail("Только для сотрудников EMS.");
  if (!emsCan(e.actor, { permission: "create", object: "work", subjectId: e.me }, await getGrants()).allowed)
    return fail("Подать отчёт вы не можете.");
  const draft = checkBriefingDraft(raw, e.me, FORM_MEDIA_KEY);
  if (typeof draft === "string") return fail(draft);
  const organizer = (await workEmployees()).find((x) => x.discordId === draft.organizerId);
  if (!organizer) return fail("Организатор не найден среди сотрудников EMS.");
  const db = getDb();
  if ((await foreignEmsMedia(db, e.me, draft.evidence.files)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const author = await workAuthor(e.viewer);
  if (!author) return fail("Обновите страницу.");
  const row = await createEmsBriefingReport(db, {
    ...author,
    organizerId: organizer.discordId,
    organizerName: organizer.name,
    periodFrom: draft.periodFrom,
    periodTo: draft.periodTo,
    work: draft.work,
    evidence: JSON.stringify(draft.evidence),
  });
  refresh(row.id);
  return { ok: true, message: `Отчёт №${row.id} отправлен организатору.`, id: row.id };
}

/** Запросить проделанную работу у сотрудника за период; срок ответа — из настроек. */
export async function requestWork(raw: unknown): Promise<WorkResult> {
  const e = await employee();
  if (!e) return fail("Только для сотрудников EMS.");
  const rights = await workRights(e.viewer);
  if (!rights.request.length) return fail("Запрашивать работу вы не можете.");
  const draft = checkWorkRequestDraft(raw, e.me);
  if (typeof draft === "string") return fail(draft);
  const staff = await workEmployees();
  const subject = staff.find((x) => x.discordId === draft.subjectId);
  if (!subject) return fail("Сотрудник не найден среди сотрудников EMS.");
  if (!canRequestFrom(rights.request, subject.departments))
    return fail("У сотрудника этого отдела запросить работу вы не можете.");
  const initiator = await workAuthor(e.viewer);
  if (!initiator) return fail("Обновите страницу.");
  const { rules } = await currentWorkRules();
  const now = new Date();
  const dueAt = workDueAt(now, rules);
  const row = await createEmsWorkRequest(
    getDb(),
    {
      subjectId: subject.discordId,
      subjectName: subject.name,
      staticId: subject.staticId,
      department: subject.departments.find((d) => rights.request.includes(d)) ?? subject.departments[0] ?? "",
      initiatorId: e.me,
      initiatorName: initiator.authorName,
      periodFrom: draft.periodFrom,
      periodTo: draft.periodTo,
      note: draft.note,
      dueAt,
      periodText: `${workPeriod(draft)} МСК`,
      dueText: `${formatMsk(dueAt)} МСК`,
    },
    now,
  );
  refresh();
  return { ok: true, message: `Запрос №${row.id} отправлен: ${subject.name}.`, id: row.id };
}

export async function cancelWorkRequest(id: number): Promise<WorkResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const r = await getEmsWorkRequest(db, id);
  if (!r || !(await workRequestAccess(viewer, r)).cancel) return fail("Отменить этот запрос вы не можете.");
  const res = await cancelEmsWorkRequest(db, { id, actorId: me });
  if (res === "status") return fail("На запрос уже ответили или он отменён.");
  refresh();
  return { ok: true, message: "Запрос отменён." };
}

/** Ответ на свой запрос: работа и доказательства. После срока — с пометкой «Поздно». */
export async function answerWorkRequest(id: number, raw: unknown): Promise<WorkResult> {
  const e = await employee();
  if (!e) return fail("Только для сотрудников EMS.");
  const db = getDb();
  const r = await getEmsWorkRequest(db, id);
  if (!r || r.subjectId !== e.me) return fail("Запрос не найден.");
  const answer = checkWorkAnswer(raw, FORM_MEDIA_KEY);
  if (typeof answer === "string") return fail(answer);
  if ((await foreignEmsMedia(db, e.me, answer.evidence.files)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const author = await workAuthor(e.viewer);
  if (!author) return fail("Обновите страницу.");
  const row = await answerEmsWorkRequest(db, {
    ...author,
    requestId: id,
    work: answer.work,
    evidence: JSON.stringify(answer.evidence),
  });
  if (row === "status") return fail("На запрос уже ответили или его отменили.");
  refresh(row.id);
  return {
    ok: true,
    message: row.late ? `Отчёт №${row.id} отправлен — после срока.` : `Отчёт №${row.id} отправлен.`,
    id: row.id,
  };
}

/** Взять на проверку (бронь 30 минут) или снять бронь. */
export async function takeWorkReport(id: number, release: boolean): Promise<WorkResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const r = await getEmsWorkReport(db, id);
  if (!r) return fail("Отчёт не найден.");
  const access = await workReportAccess(viewer, r);
  if (!access.decide) return fail("Проверять этот отчёт вы не можете.");
  const res = await takeEmsWorkReport(db, { id, actorId: me, release, force: release && access.force });
  if (res === "status") return fail("Отчёт уже проверен.");
  if (res === "taken") return fail("Отчёт проверяет другой человек.");
  refresh(id);
  return { ok: true, message: release ? "Бронь снята." : "Отчёт ваш на 30 минут." };
}

/** Принять или отклонить (комментарий при отказе обязателен). */
export async function decideWorkReport(id: number, approve: boolean, raw: unknown): Promise<WorkResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const db = getDb();
  const r = await getEmsWorkReport(db, id);
  if (!r) return fail("Отчёт не найден.");
  if (!(await workReportAccess(viewer, r)).decide) return fail("Проверять этот отчёт вы не можете.");
  const text = comment(raw);
  if (!approve && !text) return fail("Напишите причину отказа.");
  const res = await decideEmsWorkReport(db, { id, actorId: me, approve, comment: text });
  if (res === "status") return fail("Отчёт уже проверен.");
  if (res === "taken") return fail("Отчёт проверяет другой человек.");
  refresh(id);
  return { ok: true, message: approve ? "Отчёт принят." : "Отчёт отклонён." };
}

/** Настройки контроля работы (Ж4): срок ответа на запрос, варианты периода, пояснение. */
export async function saveWorkRules(base: unknown, raw: unknown): Promise<WorkResult & { version?: number }> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !(await workRights(viewer)).configure) return fail("Настройки контроля работы меняют CD/DCD.");
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkWorkRules(raw);
  if (typeof rules === "string") return fail(rules);
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: WORK_RULES_SCOPE,
    base,
    data: JSON.stringify(rules),
    authorId: me,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "norms.save",
    objectType: "norms",
    objectId: "work",
    newValue: rules,
    summary: `Настройки контроля работы: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}
