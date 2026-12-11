"use server";

import {
  checkStaffAppointment,
  checkStaffExecution,
  checkVacancy,
  EMS_POSITION_TITLE,
  emsCan,
  isEmsDepartment,
  primaryDepartment,
  STAFF_EVENT_TITLE,
  VACANCY_MANAGERS,
} from "@shelby/core/site";
import {
  closeEmsVacancy,
  createEmsVacancy,
  getEmsForm,
  getEmsSubmission,
  getEmsVacancy,
  recordInternTransfer,
  recordStaffEvent,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { actorOf, staffKindOf, submissionLink } from "./forms";
import { appointRoles } from "./members";
import { canTransferIntern, internTransferScope } from "./personnel";
import { employeeOptions } from "./punishments";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";

export type PersonnelActionResult = { ok: true; message: string } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });
const refresh = () => {
  revalidatePath("/ems/work/personnel");
  revalidatePath("/ems/work/actions");
};

/** Исполнить одобренный перевод (или перевод из EMS): ссылка на кадровый аудит, одна запись на заявку. */
export async function executeStaffTransfer(
  submissionId: number,
  raw: unknown,
): Promise<PersonnelActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a || !Number.isInteger(submissionId)) return fail("Обновите страницу.");
  const db = getDb();
  const s = await getEmsSubmission(db, submissionId);
  const form = s ? await getEmsForm(db, s.formId) : null;
  const kind = form ? staffKindOf(form) : null;
  if (!s || (kind !== "transfer" && kind !== "transfer_out")) return fail("Заявление не найдено.");
  if (s.status !== "approved") return fail("Исполнить можно только одобренное заявление.");
  const author = await actorOf(s.authorId);
  const allowed = emsCan(
    a,
    {
      permission: "assign",
      object: "staff",
      staffForm: kind,
      department: isEmsDepartment(s.department) ? s.department : null,
      subjectId: s.authorId,
      authorId: s.authorId,
      author,
    },
    await getGrants(),
  );
  if (!allowed.allowed) return fail(allowed.reason);
  const exec = checkStaffExecution(raw);
  if (typeof exec === "string") return fail(exec);
  const from = author ? (primaryDepartment(author) ?? "") : "";
  const res = await recordStaffEvent(db, {
    kind,
    userId: s.authorId,
    userName: s.authorName ?? s.authorId,
    departmentFrom: from,
    departmentTo: kind === "transfer" ? (s.department ?? "") : "",
    position: null,
    submissionId: s.id,
    auditLink: exec.auditLink,
    note: exec.note,
    actorId: me,
  });
  if (res === "done") return fail("Этот перевод уже исполнен.");
  await writeEmsAudit(db, {
    actorId: me,
    action: `staff.${kind}`,
    objectType: "staff_event",
    objectId: String(res.id),
    newValue: {
      submissionId: s.id,
      from: res.departmentFrom,
      to: res.departmentTo,
      auditLink: exec.auditLink,
    },
    summary: `${STAFF_EVENT_TITLE[kind]}: ${res.userName}${kind === "transfer" ? ` ${from || "—"} → ${res.departmentTo}` : ""}`,
  });
  refresh();
  revalidatePath(submissionLink(s.token));
  return {
    ok: true,
    message: "Исполнено. Проверьте роли в Discord — расхождения видны во вкладке «Журнал».",
  };
}

/** Исполнить перевод интерна в PM на 3 ранге: заявления нет, ссылка на кадровый аудит обязательна (№71). */
export async function executeInternTransfer(userId: string, raw: unknown): Promise<PersonnelActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !/^\d{1,20}$/.test(userId)) return fail("Обновите страницу.");
  const subject = await actorOf(userId);
  if (!subject?.employee) return fail("Это не сотрудник EMS.");
  if (!(await canTransferIntern(viewer, subject)))
    return fail("Интерна переводят HighStaff и куратор PM, HighStaff его отдела и руководство.");
  const exec = checkStaffExecution(raw);
  if (typeof exec === "string") return fail(exec);
  const name = (await employeeOptions()).find((p) => p.discordId === userId)?.name ?? userId;
  const db = getDb();
  const res = await recordInternTransfer(
    db,
    { userId, userName: name, ...exec, actorId: me },
    await internTransferScope(),
  );
  if (res === "done") return fail("Этот перевод уже исполнен: обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "staff.transfer",
    objectType: "staff_event",
    objectId: String(res.id),
    newValue: { userId, from: "IN", to: "PM", auditLink: exec.auditLink },
    summary: `${STAFF_EVENT_TITLE.transfer}: ${name} IN → PM`,
  });
  refresh();
  return {
    ok: true,
    message: "Исполнено. Проверьте роли в Discord — расхождения видны во вкладке «Журнал».",
  };
}

/** Назначить или снять должность (§7.3): права — по должности и отделу, себя — нельзя. */
export async function recordAppointment(raw: unknown): Promise<PersonnelActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a) return fail("Войдите на сайт.");
  const people = await employeeOptions();
  const e = checkStaffAppointment(raw, new Set(people.map((p) => p.discordId)));
  if (typeof e === "string") return fail(e);
  const allowed = emsCan(
    a,
    {
      permission: e.kind === "appoint" ? "assign" : "revoke",
      object: "staff",
      department: e.department,
      position: e.position,
      subjectId: e.userId,
    },
    await getGrants(),
  );
  if (!allowed.allowed) return fail(allowed.reason);
  const name = people.find((p) => p.discordId === e.userId)!.name;
  const db = getDb();
  const res = await recordStaffEvent(db, {
    kind: e.kind,
    userId: e.userId,
    userName: name,
    departmentFrom: "",
    departmentTo: e.department,
    position: e.position,
    submissionId: null,
    auditLink: e.auditLink,
    note: e.note,
    actorId: me,
  });
  if (res === "done") return fail("Запись не создалась: обновите страницу.");
  const title = `${EMS_POSITION_TITLE[e.position]} ${e.department}`;
  await writeEmsAudit(db, {
    actorId: me,
    action: `staff.${e.kind}`,
    objectType: "staff_event",
    objectId: String(res.id),
    newValue: { userId: e.userId, department: e.department, position: e.position, auditLink: e.auditLink },
    summary: `${STAFF_EVENT_TITLE[e.kind]}: ${name} — ${title}`,
  });
  const roles = await appointRoles(viewer, e);
  refresh();
  revalidatePath(`/ems/work/members/${e.userId}`);
  return {
    ok: true,
    message: `${STAFF_EVENT_TITLE[e.kind]} записано: ${name}, ${title}. ${roles ?? "Какие роли выдать и снять в Discord — на карточке сотрудника."}`,
  };
}

// ---------------- Вакансии ----------------

const canPublishVacancy = async (department: string, vacancy: string) => {
  const viewer = await getViewer();
  const a = viewer.actor;
  if (!a || !viewer.discordId || !isEmsDepartment(department)) return null;
  return emsCan(a, { permission: "publish", object: "staff", department, vacancy }, await getGrants()).allowed
    ? viewer.discordId
    : null;
};

export async function openVacancy(raw: unknown): Promise<PersonnelActionResult> {
  const v = checkVacancy(raw);
  if (typeof v === "string") return fail(v);
  const me = await canPublishVacancy(v.department, v.title);
  if (!me) return fail(`Эту вакансию вам открыть нельзя. Кто открывает: ${VACANCY_MANAGERS}.`);
  const db = getDb();
  const row = await createEmsVacancy(db, { ...v, actorId: me });
  await writeEmsAudit(db, {
    actorId: me,
    action: "vacancy.open",
    objectType: "vacancy",
    objectId: String(row.id),
    newValue: v,
    summary: `Вакансия открыта: ${v.title} (${v.department})`,
  });
  revalidatePath("/ems/vacancies");
  return { ok: true, message: "Вакансия открыта." };
}

export async function closeVacancy(id: number): Promise<PersonnelActionResult> {
  if (!Number.isInteger(id)) return fail("Обновите страницу.");
  const db = getDb();
  const v = await getEmsVacancy(db, id);
  if (!v) return fail("Вакансия не найдена.");
  const me = await canPublishVacancy(v.department, v.title);
  if (!me) return fail(`Эту вакансию вам закрыть нельзя. Кто закрывает: ${VACANCY_MANAGERS}.`);
  const res = await closeEmsVacancy(db, id, me);
  if (res === "missing") return fail("Вакансия уже закрыта.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "vacancy.close",
    objectType: "vacancy",
    objectId: String(id),
    summary: `Вакансия закрыта: ${v.title} (${v.department})`,
  });
  revalidatePath("/ems/vacancies");
  return { ok: true, message: "Вакансия закрыта." };
}
