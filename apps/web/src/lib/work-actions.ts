"use server";

import {
  type BriefingDraft,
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
  getEmsBriefing,
  getEmsWorkReport,
  getEmsWorkRequest,
  saveEmsNorms,
  takeEmsWorkReport,
  updateEmsBriefing,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { formatMsk } from "./format";
import { getViewer } from "./viewer";
import {
  briefingOrganizers,
  canManageBriefing,
  requestableEmployees,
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
  const subject = (await requestableEmployees(e.viewer)).find((x) => x.discordId === draft.subjectId);
  if (!subject) return fail("У этого сотрудника запросить работу нельзя.");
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

/** Поля брифинга для базы из проверенной формы; строка — ошибка. */
async function briefingFields(
  draft: BriefingDraft,
  organizer: { id: string; name: string },
  former: readonly string[],
) {
  const staff = await workEmployees();
  const participants = staff.filter((x) => draft.participants.includes(x.discordId));
  // Ушедшего с сервера участника при правке просто не остаётся.
  if (draft.participants.some((id) => !former.includes(id) && !staff.some((x) => x.discordId === id)))
    return "Часть участников не найдена среди сотрудников EMS. Обновите страницу.";
  if (!participants.length) return "Выберите участников.";
  // С руководства отчёт не запрашивают (№111).
  const leaders = new Set(staff.filter((x) => x.leader).map((x) => x.discordId));
  const reporters = draft.report?.reporters.filter((id) => !leaders.has(id)) ?? [];
  if (draft.report && !reporters.length)
    return "С руководства отчёт не запрашивают: отметьте других участников.";
  const report = draft.report && { ...draft.report, reporters };
  return {
    title: draft.title,
    heldAt: draft.heldAt,
    heldText: `${formatMsk(draft.heldAt)} МСК`,
    organizerId: organizer.id,
    organizerName: organizer.name,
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
  };
}

/** Создать брифинг (HAD); с отчётом — запросы тем, с кого он нужен. */
export async function createBriefing(raw: unknown): Promise<WorkResult> {
  const e = await employee();
  if (!e) return fail("Только для сотрудников EMS.");
  if (!(await workRights(e.viewer)).briefing) return fail("Брифинги создаёт HAD.");
  const draft = checkBriefingDraft(raw, e.me);
  if (typeof draft === "string") return fail(draft);
  const organizer = await workAuthor(e.viewer);
  if (!organizer) return fail("Обновите страницу.");
  const fields = await briefingFields(draft, { id: e.me, name: organizer.authorName }, []);
  if (typeof fields === "string") return fail(fields);
  const row = await createEmsBriefing(getDb(), fields);
  refresh();
  return { ok: true, message: `Брифинг №${row.id} создан, участники получат уведомление.`, id: row.id };
}

/** Изменить брифинг (№100): тема, время, ответственный, участники, отчёт. */
export async function updateBriefing(id: number, raw: unknown): Promise<WorkResult> {
  const e = await employee();
  if (!e) return fail("Только для сотрудников EMS.");
  const db = getDb();
  const b = await getEmsBriefing(db, id);
  if (!b || b.cancelledAt) return fail("Брифинг не найден или отменён.");
  if (!(await canManageBriefing(e.viewer, b.organizerId)))
    return fail("Чужой брифинг меняет старший состав HAD.");
  const wanted = (raw as { organizerId?: unknown } | null)?.organizerId;
  let organizer = { id: b.organizerId, name: b.organizerName };
  if (wanted !== b.organizerId) {
    const found = (await briefingOrganizers()).find((x) => x.discordId === wanted);
    if (!found) return fail("Ответственный — сотрудник HAD или CD/DCD.");
    organizer = { id: found.discordId, name: found.name };
  }
  const draft = checkBriefingDraft(raw, organizer.id, new Date(), b);
  if (typeof draft === "string") return fail(draft);
  const former = (JSON.parse(b.participants) as { id: string }[]).map((p) => p.id);
  const fields = await briefingFields(draft, organizer, former);
  if (typeof fields === "string") return fail(fields);
  if ((await updateEmsBriefing(db, { ...fields, id, actorId: e.me })) === "status")
    return fail("Брифинг уже отменён.");
  await writeEmsAudit(db, {
    actorId: e.me,
    action: "briefing.update",
    objectType: "briefing",
    objectId: String(id),
    newValue: { title: fields.title, heldAt: fields.heldAt, organizerId: fields.organizerId },
    summary: `Брифинг №${id} изменён: ${fields.title}`.slice(0, 200),
  });
  refresh();
  return { ok: true, message: "Брифинг изменён, участники получат уведомление.", id };
}

export async function cancelBriefing(id: number): Promise<WorkResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const b = await getEmsBriefing(getDb(), id);
  if (!b) return fail("Брифинг не найден.");
  if (!(await canManageBriefing(viewer, b.organizerId)))
    return fail("Чужой брифинг отменяет старший состав HAD.");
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
