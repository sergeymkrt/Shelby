"use server";

import {
  checkBriefingDraft,
  checkWorkAnswer,
  checkWorkRequestDraft,
  checkWorkRules,
  FORM_MEDIA_KEY,
  WORK_LIMITS,
  WORK_RULES_SCOPE,
} from "@shelby/core/site";
import {
  answerEmsWorkRequest,
  cancelEmsBriefing,
  cancelEmsWorkRequest,
  createEmsBriefing,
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
import { getViewer } from "./viewer";
import {
  canRequestFrom,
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

/** Запросить проделанную работу у сотрудника за период; срок ответа задаёт инициатор. */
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
  const { dueAt } = draft;
  const row = await createEmsWorkRequest(getDb(), {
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
  });
  refresh();
  return { ok: true, message: `Запрос №${row.id} отправлен: ${subject.name}.`, id: row.id };
}

/** Создать брифинг (HighStaff HAD); с отчётом — запросы тем, с кого он нужен. */
export async function createBriefing(raw: unknown): Promise<WorkResult> {
  const e = await employee();
  if (!e) return fail("Только для сотрудников EMS.");
  if (!(await workRights(e.viewer)).briefing) return fail("Брифинги создаёт старший состав HAD.");
  const draft = checkBriefingDraft(raw, e.me);
  if (typeof draft === "string") return fail(draft);
  const staff = await workEmployees();
  const participants = staff.filter((x) => draft.participants.includes(x.discordId));
  if (participants.length !== draft.participants.length)
    return fail("Часть участников не найдена среди сотрудников EMS. Обновите страницу.");
  const organizer = await workAuthor(e.viewer);
  if (!organizer) return fail("Обновите страницу.");
  const { report } = draft;
  const row = await createEmsBriefing(getDb(), {
    title: draft.title,
    heldAt: draft.heldAt,
    heldText: `${formatMsk(draft.heldAt)} МСК`,
    organizerId: e.me,
    organizerName: organizer.authorName,
    participants: participants.map((p) => ({
      id: p.discordId,
      name: p.name,
      staticId: p.staticId,
      department: p.departments[0] ?? "",
    })),
    note: draft.note,
    report: report && {
      ...report,
      periodText: `${workPeriod(report)} МСК`,
      dueText: `${formatMsk(report.dueAt)} МСК`,
    },
  });
  refresh();
  return { ok: true, message: `Брифинг №${row.id} создан, участники получат уведомление.`, id: row.id };
}

export async function cancelBriefing(id: number): Promise<WorkResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !(await workRights(viewer)).briefing) return fail("Брифинги отменяет старший состав HAD.");
  if ((await cancelEmsBriefing(getDb(), { id, actorId: me })) === "status")
    return fail("Брифинг уже отменён.");
  refresh();
  return { ok: true, message: "Брифинг отменён." };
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
  if (new Date() < r.periodTo) return fail("Период ещё не закончился.");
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
