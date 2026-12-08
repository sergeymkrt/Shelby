"use server";

import {
  checkExamResult,
  checkExamRules,
  checkExamSchedule,
  checkExamSignup,
  EXAM_LIMITS,
  type ExamDepartment,
  emsCan,
  examKindAllowed,
  examRulesScope,
  isExamKind,
  type ExamKind,
  FORM_MEDIA_KEY,
  isExamDepartment,
} from "@shelby/core/site";
import {
  cancelEmsExam,
  createEmsExam,
  foreignEmsMedia,
  getEmsExam,
  listEmsExamHistory,
  resultEmsExam,
  saveEmsNorms,
  scheduleEmsExam,
  takeEmsExam,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { absenceProfile } from "./absences";
import { getDb } from "./db";
import { allExamRules, examAccess, examSignupDepartments, voiceChannels } from "./exams";
import { formatMsk } from "./format";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";

export type ExamActionResult = { ok: true; message: string; id?: number } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

function refresh(id?: number) {
  revalidatePath("/ems/work/exams");
  revalidatePath("/ems/me/exams");
  revalidatePath("/ems/work/actions");
  if (id) revalidatePath(`/ems/exams/${id}`);
}

/** Записаться на экзамен или лекцию: экзамен — из списка отдела, с учётом предела попыток. */
export async function signUpExam(raw: unknown): Promise<ExamActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a?.employee) return fail("Только для сотрудников EMS.");
  if (!emsCan(a, { permission: "create", object: "exams", subjectId: me }, await getGrants()).allowed)
    return fail("Записаться вы не можете.");
  const db = getDb();
  const [rules, lectures, history, profile] = await Promise.all([
    allExamRules(),
    allExamRules("lecture"),
    listEmsExamHistory(db, me),
    absenceProfile(viewer),
  ]);
  const draft = checkExamSignup(raw, (d, kind) => (kind === "lecture" ? lectures : rules)[d], history);
  if (typeof draft === "string") return fail(draft);
  if (!(await examSignupDepartments(viewer)).includes(draft.department))
    return fail("Записаться можно только на экзамены своего отдела.");
  if (!profile) return fail("Обновите страницу.");
  const row = await createEmsExam(db, {
    subjectId: me,
    subjectName: profile.subjectName,
    staticId: profile.staticId,
    subjectDepartment: profile.department,
    rank: profile.rank,
    kind: draft.kind,
    department: draft.department,
    examKey: draft.exam.id,
    examTitle: draft.exam.title,
    note: draft.note,
    rules: rules[draft.department],
  });
  if (typeof row === "string") return fail(row);
  refresh(row.id);
  return {
    ok: true,
    message: `Запись №${row.id}: ${draft.exam.title}. Экзаменатор назначит время — придёт уведомление.`,
    id: row.id,
  };
}

async function load(id: number) {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return null;
  const e = await getEmsExam(getDb(), id);
  if (!e) return null;
  const profile = await absenceProfile(viewer);
  return { viewer, me, e, access: await examAccess(viewer, e), name: profile?.subjectName ?? me };
}

/** Взять в работу или снять с себя; старший снимает чужого экзаменатора (release + force). */
export async function takeExam(id: number, release: boolean): Promise<ExamActionResult> {
  const c = await load(id);
  if (!c) return fail("Запись не найдена.");
  const force = release && c.access.force;
  if (!c.access.conduct && !force) return fail("Вести эту запись вы не можете.");
  const res = await takeEmsExam(getDb(), { id, actorId: c.me, actorName: c.name, release, force });
  if (res === "status") return fail("Запись уже закрыта или свободна.");
  if (res === "taken") return fail("Запись ведёт другой экзаменатор.");
  refresh(id);
  return { ok: true, message: release ? "Запись снова свободна." : "Запись ваша: назначьте время." };
}

/** Назначить или перенести время и голосовой канал. */
export async function scheduleExam(id: number, raw: unknown): Promise<ExamActionResult> {
  const c = await load(id);
  if (!c) return fail("Запись не найдена.");
  if (!c.access.conduct) return fail("Назначать эту запись вы не можете.");
  const voices = await voiceChannels();
  const s = checkExamSchedule(raw, new Set(voices.map((v) => v.channelId)));
  if (typeof s === "string") return fail(s);
  const channel = voices.find((v) => v.channelId === s.channelId)!;
  const res = await scheduleEmsExam(getDb(), {
    id,
    actorId: c.me,
    actorName: c.name,
    scheduledAt: s.scheduledAt,
    channelId: channel.channelId,
    channelName: channel.name,
    whenText: `${formatMsk(s.scheduledAt)} МСК`,
    whereText: `голосовой канал «${channel.name}»`,
  });
  if (res === "status") return fail("Запись уже закрыта.");
  if (res === "taken") return fail("Запись ведёт другой экзаменатор.");
  refresh(id);
  return { ok: true, message: `Назначено на ${formatMsk(s.scheduledAt)} МСК.` };
}

/** Результат: сдан / не сдан (у лекции — был / не был). */
export async function resultExam(id: number, raw: unknown): Promise<ExamActionResult> {
  const c = await load(id);
  if (!c) return fail("Запись не найдена.");
  if (!c.access.conduct) return fail("Ставить результат вы не можете.");
  const r = checkExamResult(raw, FORM_MEDIA_KEY);
  if (typeof r === "string") return fail(r);
  const db = getDb();
  if ((await foreignEmsMedia(db, c.me, r.evidence.files)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const res = await resultEmsExam(db, {
    id,
    actorId: c.me,
    actorName: c.name,
    passed: r.passed,
    comment: r.comment,
    evidence: JSON.stringify(r.evidence),
  });
  if (res === "status") return fail("Результат уже стоит или запись отменена.");
  if (res === "taken") return fail("Запись ведёт другой экзаменатор.");
  refresh(id);
  return { ok: true, message: "Результат записан." };
}

/** Отменить до результата: сам сотрудник или экзаменатор. */
export async function cancelExam(id: number, raw: unknown): Promise<ExamActionResult> {
  const c = await load(id);
  if (!c) return fail("Запись не найдена.");
  if (!c.access.cancel) return fail("Отменить эту запись вы не можете.");
  const comment = typeof raw === "string" ? raw.trim().slice(0, EXAM_LIMITS.comment) : "";
  const res = await cancelEmsExam(getDb(), { id, actorId: c.me, comment: comment || null });
  if (res === "status") return fail("Запись уже закрыта.");
  refresh(id);
  return { ok: true, message: "Запись отменена." };
}

/** Настройки экзаменов отдела (Ж4): список экзаменов, предел попыток, пояснение. */
export async function saveExamRules(
  department: unknown,
  base: unknown,
  raw: unknown,
  kind: ExamKind = "exam",
): Promise<ExamActionResult & { version?: number }> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const a = viewer.actor;
  if (!me || !a || !isExamDepartment(department) || !isExamKind(kind) || !examKindAllowed(kind, department))
    return fail("Обновите страницу.");
  const d: ExamDepartment = department;
  if (!emsCan(a, { permission: "configure", object: "exams", department: d }, await getGrants()).allowed)
    return fail(
      d === "IN" ? "Экзамены IN настраивает куратор DI." : `Экзамены ${d} настраивает куратор ${d}.`,
    );
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkExamRules(raw, () => crypto.randomUUID().replace(/-/g, "").slice(0, 10));
  if (typeof rules === "string") return fail(rules);
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: examRulesScope(d, kind),
    base,
    data: JSON.stringify(rules),
    authorId: me,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "norms.save",
    objectType: "norms",
    objectId: `${kind}:${d}`,
    newValue: rules,
    summary: `${kind === "lecture" ? "Лекции" : "Экзамены"} ${d}: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}
