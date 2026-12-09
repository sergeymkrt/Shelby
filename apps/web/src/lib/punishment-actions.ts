"use server";

import {
  decisionTone,
  checkEvidence,
  checkPunishmentDraft,
  checkPunishmentRules,
  canRequest,
  DECISION_COMMENT_MAX,
  FORM_MEDIA_KEY,
  type FormMediaKind,
  isPunishmentRequestKind,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_RULES_SCOPE,
  PUNISHMENT_TEXT,
  type PunishmentDraft,
  type PunishmentKind,
  type PunishmentTrack,
  punishmentSteps,
  stepLabel,
} from "@shelby/core/site";
import {
  cancelEmsPunishment,
  countActiveStrict,
  createEmsPunishment,
  createEmsPunishmentRequest,
  decideEmsPunishment,
  decideEmsPunishmentRequest,
  type EmsPunishmentRow,
  foreignEmsMedia,
  getEmsPunishment,
  getEmsPunishmentRequest,
  listCharter,
  notify,
  resubmitEmsPunishment,
  saveEmsNorms,
  withdrawEmsPunishment,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { formatMsk } from "./format";
import {
  appealReviewerIds,
  currentPunishmentRules,
  disciplineRights,
  type EmployeeOption,
  employeeOptions,
  hadHighStaffIds,
  projectReviewerIds,
  punishDenied,
  punishmentAccess,
} from "./punishments";
import { issueMediaUpload, type UploadTicket } from "./uploads";
import { getViewer, type Viewer } from "./viewer";

export type PunishmentResult = { ok: true; message: string; id?: number } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });
const kindTitle = (k: string) => PUNISHMENT_KIND_TITLE[k as PunishmentKind] ?? k;
const cardLink = (id: number) => `/ems/work/discipline/${id}`;

function refresh(id?: number) {
  revalidatePath("/ems/work/discipline", "layout");
  revalidatePath("/ems/me/discipline");
  revalidatePath("/ems/work/actions");
  if (id) revalidatePath(cardLink(id));
}

/** Ссылка на загрузку доказательства: взыскание, отработка, обжалование — любой сотрудник EMS. */
export async function requestEvidenceUpload(
  kind: FormMediaKind,
  file: { type: string; size: number },
): Promise<UploadTicket> {
  const viewer = await getViewer();
  if (!viewer.discordId || !viewer.actor?.employee)
    return { ok: false, message: "Только для сотрудников EMS." };
  return issueMediaUpload(viewer.discordId, kind, file);
}

/** Проект из формы: сотрудник из списка (имя, Static и категория — с сайта). */
async function resolveDraft(
  raw: unknown,
  me: string,
): Promise<
  | {
      draft: PunishmentDraft;
      subjectName: string;
      staticId: string | null;
      track: PunishmentTrack;
      who: EmployeeOption;
      articleNumber: string;
      evidence: string;
    }
  | string
> {
  const draft = checkPunishmentDraft(raw, FORM_MEDIA_KEY);
  if (typeof draft === "string") return draft;
  if (draft.subjectId === me) return "Себе взыскание не выдают.";
  const who = (await employeeOptions()).find((e) => e.discordId === draft.subjectId);
  if (!who) return "Сотрудника нет на сервере EMS: выберите из списка.";
  let articleNumber = "";
  if (draft.articleId) {
    const article = (await listCharter(getDb())).articles.find((a) => a.id === draft.articleId);
    if (!article) return "Статья устава не найдена.";
    articleNumber = article.number;
  }
  if ((await foreignEmsMedia(getDb(), me, draft.evidence.files)).length)
    return "Часть файлов не найдена: загрузите их заново.";
  return {
    draft,
    subjectName: who.name,
    staticId: who.staticId,
    track: who.track,
    who,
    articleNumber,
    evidence: JSON.stringify(draft.evidence),
  };
}

/** Уведомление сотруднику о вступившем в силу взыскании; о втором выговоре («2/3») — отдельное. */
async function noticeSubject(p: EmsPunishmentRow, secondId: number | null) {
  const second = secondId ? await getEmsPunishment(getDb(), secondId) : null;
  for (const row of second ? [p, second] : [p]) await noticeOne(row);
}

async function noticeOne(p: EmsPunishmentRow) {
  if (!p.subjectId) return;
  const { rules } = await currentPunishmentRules();
  const step = stepLabel(p, rules);
  await notify(getDb(), {
    recipients: [p.subjectId],
    category: "discipline",
    group: "mine_discipline",
    tone: "bad",
    title: `Взыскание №${p.id}: ${kindTitle(p.kind)}${step ? ` (${step})` : ""}`,
    body: [
      p.articleNumber ? `Статья ${p.articleNumber}.` : "",
      p.reason,
      p.dueAt ? `Отработать до ${formatMsk(p.dueAt)} МСК.` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    link: "/ems/me/discipline",
    dedupeKey: `punishment:${p.id}:active`,
  });
}

/**
 * Создать взыскание: проект на одобрение HighStaff HAD или, если можно, выдать сразу (§7.4).
 * Отдел — тот, что выбран в форме; права проверяются по нему.
 */
export async function createPunishment(raw: unknown, issueNow: boolean): Promise<PunishmentResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  const r = await resolveDraft(raw, me);
  if (typeof r === "string") return fail(r);
  const denied = await punishDenied(viewer, issueNow ? "assign" : "create", r.draft.department, r.who);
  if (denied) return fail(denied);
  const { rules, version } = await currentPunishmentRules();
  const p = await createEmsPunishment(getDb(), {
    subjectId: r.draft.subjectId,
    subjectName: r.subjectName,
    staticId: r.staticId,
    department: r.draft.department,
    track: r.track,
    kind: r.draft.kind,
    articleId: r.draft.articleId,
    articleNumber: r.articleNumber,
    reason: r.draft.reason,
    evidence: r.evidence,
    authorId: me,
    issue: issueNow ? { rules, rulesVersion: version || null } : null,
    kindTitle: kindTitle(r.draft.kind),
  });
  if (!p) return fail("Взыскание не записалось. Обновите страницу.");
  if (issueNow) await noticeSubject(p, p.secondId);
  else
    await notify(getDb(), {
      recipients: (await projectReviewerIds(r.who.senior)).filter((x) => x !== me),
      category: "discipline",
      group: "rv_discipline",
      title: `Взыскание №${p.id} ждёт одобрения`,
      body: `${kindTitle(p.kind)} — ${p.subjectName}`,
      link: cardLink(p.id),
      dedupeKey: `punishment:${p.id}:pending`,
    });
  refresh(p.id);
  return {
    ok: true,
    message: issueNow
      ? p.secondId
        ? `Взыскания №${p.id} и №${p.secondId} выданы.`
        : `Взыскание №${p.id} выдано.`
      : `Проект №${p.id} отправлен на одобрение.`,
    id: p.id,
  };
}

/**
 * Массовое взыскание одному из списка: отдел — из профиля (нет отдела — без отдела); можно выдать — сразу,
 * иначе проектом на одобрение (№104, №107). Строка — почему нельзя.
 */
async function massPlan(
  viewer: Viewer,
  who: EmployeeOption,
): Promise<{ department: string; issueNow: boolean } | string> {
  let denied = "Создать взыскание вы не можете.";
  for (const permission of ["assign", "create"] as const)
    for (const department of who.departments.length ? who.departments : [""]) {
      const no = await punishDenied(viewer, permission, department, who);
      if (no === null) return { department, issueNow: permission === "assign" };
      denied = no;
    }
  return denied;
}

/** Проекты массового взыскания — одним уведомлением тем, кто одобряет, а не по каждому сотруднику. */
async function noticeProjects(
  projects: { row: EmsPunishmentRow; senior: boolean }[],
  me: string,
  batchKey: string,
) {
  for (const senior of [false, true]) {
    const rows = projects.filter((p) => p.senior === senior).map((p) => p.row);
    if (!rows.length) continue;
    await notify(getDb(), {
      recipients: (await projectReviewerIds(senior)).filter((x) => x !== me),
      category: "discipline",
      group: "rv_discipline",
      title:
        rows.length === 1
          ? `Взыскание №${rows[0]!.id} ждёт одобрения`
          : `Взыскания ждут одобрения: ${rows.length}`,
      body: `${kindTitle(rows[0]!.kind)} — ${rows.map((p) => p.subjectName).join(", ")}`.slice(0, 1000),
      link: rows.length === 1 ? cardLink(rows[0]!.id) : "/ems/work/discipline?tab=attention",
      dedupeKey: `punishment-mass:${batchKey}:${senior ? "senior" : "staff"}`,
    });
  }
}

export interface MassPreviewRow {
  discordId: string;
  name: string;
  result: string;
  /** Не выдаётся сразу: уйдёт проектом на одобрение. */
  project: boolean;
  /** Этому человеку нельзя. */
  denied: boolean;
}

/** Предпросмотр массового взыскания: какая ступень и мера выйдет у каждого (§10.2). */
export async function previewMass(subjectIds: unknown, kind: unknown): Promise<MassPreviewRow[] | string> {
  const viewer = await getViewer();
  const { issue, create } = await disciplineRights(viewer);
  if (!viewer.discordId || (!issue.length && !create.length)) return "Массовое взыскание вам недоступно.";
  if (!Array.isArray(subjectIds) || !subjectIds.length) return "Выберите сотрудников.";
  if (subjectIds.length > 50) return "Не больше 50 сотрудников за раз.";
  const k = (typeof kind === "string" ? kind : "") as PunishmentKind;
  if (!PUNISHMENT_KIND_TITLE[k]) return "Выберите вид взыскания.";
  const people = (await employeeOptions()).filter((e) => subjectIds.includes(e.discordId));
  const active = await countActiveStrict(
    getDb(),
    people.map((p) => p.discordId),
  );
  const { rules } = await currentPunishmentRules();
  const now = new Date();
  const rows: MassPreviewRow[] = [];
  for (const p of people) {
    const base = { discordId: p.discordId, name: p.name, project: false, denied: false };
    if (p.discordId === viewer.discordId) {
      rows.push({ ...base, result: "Себе нельзя — пропущен" });
      continue;
    }
    const plan = await massPlan(viewer, p);
    if (typeof plan === "string") {
      rows.push({ ...base, result: plan, denied: true });
      continue;
    }
    const steps = punishmentSteps(k, p.track, active.get(p.discordId) ?? 0, rules, now);
    const step = steps.at(-1);
    const result = !step
      ? kindTitle(k)
      : step.final
        ? `${step.step}/${step.limit} · ${rules.finalMeasure[p.track]}`
        : `${step.step}/${step.limit}, отработать${steps.length > 1 ? " оба" : ""} за ${rules.hours[p.track]} ч`;
    rows.push({
      ...base,
      name: [p.name, plan.department].filter(Boolean).join(" · "),
      result: plan.issueNow ? result : `${result} · после одобрения ${p.senior ? "CD/DCD" : "HAD"}`,
      project: !plan.issueNow,
    });
  }
  return rows;
}

/**
 * Массовое взыскание: одна операция (batchKey) — по взысканию каждому, ступень и срок у каждого свои,
 * история и ЛС — по каждому. Повтор с тем же ключом второй раз не выдаёт.
 */
export async function issueMass(
  raw: unknown,
  subjectIds: unknown,
  batchKey: unknown,
): Promise<{ ok: true; message: string; issued: number[] } | { ok: false; message: string }> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me) return fail("Войдите через Discord.");
  if (typeof batchKey !== "string" || !/^[A-Za-z0-9_-]{8,32}$/.test(batchKey))
    return fail("Обновите страницу.");
  if (!Array.isArray(subjectIds) || !subjectIds.length || subjectIds.length > 50)
    return fail("Выберите от 1 до 50 сотрудников.");
  const people = (await employeeOptions()).filter(
    (e) => subjectIds.includes(e.discordId) && e.discordId !== me,
  );
  if (!people.length) return fail("Сотрудники не найдены.");
  const base = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  // До первой записи: всем или никому.
  const plans = new Map<string, { department: string; issueNow: boolean }>();
  for (const who of people) {
    const plan = await massPlan(viewer, who);
    if (typeof plan === "string") return fail(`${who.name}: ${plan}`);
    plans.set(who.discordId, plan);
  }
  const { rules, version } = await currentPunishmentRules();
  const issued: number[] = [];
  const projects: { row: EmsPunishmentRow; senior: boolean }[] = [];
  for (const who of people) {
    const { department, issueNow } = plans.get(who.discordId)!;
    const r = await resolveDraft({ ...base, subjectId: who.discordId, department }, me);
    if (typeof r === "string") {
      await noticeProjects(projects, me, batchKey);
      return fail(
        issued.length || projects.length
          ? `${r} Выдано: ${issued.length}, на одобрении: ${projects.length}.`
          : r,
      );
    }
    const p = await createEmsPunishment(getDb(), {
      subjectId: who.discordId,
      subjectName: r.subjectName,
      staticId: r.staticId,
      department: r.draft.department,
      track: r.track,
      kind: r.draft.kind,
      articleId: r.draft.articleId,
      articleNumber: r.articleNumber,
      reason: r.draft.reason,
      evidence: r.evidence,
      authorId: me,
      issue: issueNow ? { rules, rulesVersion: version || null } : null,
      batchKey,
      kindTitle: kindTitle(r.draft.kind),
    });
    if (p && !issueNow) projects.push({ row: p, senior: who.senior });
    else if (p) {
      issued.push(p.id);
      if (p.secondId) issued.push(p.secondId);
      await noticeSubject(p, p.secondId);
    }
  }
  await noticeProjects(projects, me, batchKey);
  refresh();
  return {
    ok: true,
    message: [
      issued.length || !projects.length ? `Выдано взысканий: ${issued.length}.` : "",
      projects.length ? `Отправлено на одобрение: ${projects.length}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
    issued,
  };
}

/** Одобрить или отклонить проект (HighStaff HAD; старшему составу — только CD/DCD). Отказ — с причиной. */
export async function decidePunishment(
  id: number,
  approve: boolean,
  comment: string,
): Promise<PunishmentResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const db = getDb();
  const p = await getEmsPunishment(db, id);
  if (!me || !p) return fail("Взыскание не найдено.");
  if (!(await punishmentAccess(viewer, p)).decide)
    return fail("Решение по этому взысканию принимает другой человек.");
  const c = comment.trim().slice(0, DECISION_COMMENT_MAX);
  if (!approve && !c) return fail("Напишите причину отказа.");
  const { rules, version } = await currentPunishmentRules();
  const row = await decideEmsPunishment(db, {
    id,
    actorId: me,
    approve,
    comment: c || null,
    rules,
    rulesVersion: version || null,
    kindTitle: kindTitle(p.kind),
  });
  if (!row) return fail("Решение уже приняли. Обновите страницу.");
  if (approve) await noticeSubject(row, row.secondId);
  if (row.authorId !== me)
    await notify(db, {
      recipients: [row.authorId],
      category: "discipline",
      group: "rv_discipline",
      tone: decisionTone(approve),
      title: `Взыскание №${id}: ${approve ? "одобрено" : "проект отклонён"}`,
      body: c ? `Комментарий: ${c}` : "",
      link: cardLink(id),
      dedupeKey: `punishment:${id}:decided:${Date.now()}`,
    });
  refresh(id);
  return {
    ok: true,
    message: approve
      ? row.secondId
        ? `Вступили в силу два выговора: №${id} и №${row.secondId}.`
        : "Взыскание вступило в силу."
      : "Проект отклонён: автор может исправить.",
  };
}

/** Автор исправляет отклонённый проект и отправляет снова. */
export async function resubmitPunishment(id: number, raw: unknown): Promise<PunishmentResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const db = getDb();
  const p = await getEmsPunishment(db, id);
  if (!me || !p || p.authorId !== me) return fail("Взыскание не найдено.");
  const r = await resolveDraft(raw, me);
  if (typeof r === "string") return fail(r);
  const denied = await punishDenied(viewer, "create", r.draft.department, r.who);
  if (denied) return fail(denied);
  const ok = await resubmitEmsPunishment(db, {
    id,
    authorId: me,
    patch: {
      subjectId: r.draft.subjectId,
      subjectName: r.subjectName,
      staticId: r.staticId,
      department: r.draft.department,
      track: r.track,
      kind: r.draft.kind,
      articleId: r.draft.articleId,
      articleNumber: r.articleNumber,
      reason: r.draft.reason,
      evidence: r.evidence,
    },
  });
  if (!ok) return fail("Исправить можно только отклонённый проект.");
  await notify(db, {
    recipients: (await projectReviewerIds(r.who.senior)).filter((x) => x !== me),
    category: "discipline",
    group: "rv_discipline",
    title: `Взыскание №${id} исправлено и ждёт одобрения`,
    body: `${kindTitle(r.draft.kind)} — ${r.subjectName}`,
    link: cardLink(id),
    dedupeKey: `punishment:${id}:resubmit:${Date.now()}`,
  });
  refresh(id);
  return { ok: true, message: "Проект снова на одобрении.", id };
}

export async function withdrawPunishment(id: number): Promise<PunishmentResult> {
  const viewer = await getViewer();
  if (!viewer.discordId) return fail("Войдите через Discord.");
  if (!viewer.actor?.employee && !viewer.access.admin)
    return fail("Отозвать проект может только сотрудник EMS.");
  if (!(await withdrawEmsPunishment(getDb(), id, viewer.discordId)))
    return fail("Отозвать можно только свой проект, пока он не вступил в силу.");
  refresh(id);
  return { ok: true, message: "Проект отозван." };
}

/** Отменить действующее взыскание: аннулировано, с причиной (HighStaff HAD, CD/DCD). */
export async function cancelPunishment(id: number, comment: string): Promise<PunishmentResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const db = getDb();
  const p = await getEmsPunishment(db, id);
  if (!me || !p) return fail("Взыскание не найдено.");
  if (!(await punishmentAccess(viewer, p)).cancel) return fail("Отменить это взыскание вы не можете.");
  const c = comment.trim().slice(0, DECISION_COMMENT_MAX);
  if (!c) return fail("Напишите, почему взыскание отменяется.");
  const row = await cancelEmsPunishment(db, { id, actorId: me, comment: c, kindTitle: kindTitle(p.kind) });
  if (!row) return fail("Взыскание уже не действует. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "punishment.cancel",
    objectType: "punishment",
    objectId: String(id),
    oldValue: { status: "active" },
    newValue: { status: "annulled", comment: c },
    summary: `Взыскание №${id} (${p.subjectName}) отменено`,
  });
  if (row.subjectId)
    await notify(db, {
      recipients: [row.subjectId],
      category: "discipline",
      group: "mine_discipline",
      tone: "good",
      title: `Взыскание №${id} отменено`,
      body: `Причина: ${c}`,
      link: "/ems/me/discipline",
      dedupeKey: `punishment:${id}:cancel`,
    });
  refresh(id);
  return { ok: true, message: "Взыскание аннулировано." };
}

/** Сотрудник подаёт отработку или обжалование своего действующего взыскания (В7). */
export async function submitPunishmentRequest(
  punishmentId: number,
  kind: unknown,
  body: unknown,
  evidence: unknown,
): Promise<PunishmentResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const db = getDb();
  const p = await getEmsPunishment(db, punishmentId);
  if (!me || !p || p.subjectId !== me) return fail("Взыскание не найдено.");
  if (!isPunishmentRequestKind(kind)) return fail("Не понятно, что подаётся.");
  const blocked = canRequest(p, kind);
  if (blocked) return fail(blocked);
  const text = typeof body === "string" ? body.replace(/\r\n/g, "\n").trim() : "";
  if (!text)
    return fail(kind === "workoff" ? "Опишите, как отработали." : "Напишите, почему взыскание неверно.");
  if (text.length > PUNISHMENT_TEXT.request) return fail(`Не длиннее ${PUNISHMENT_TEXT.request} знаков.`);
  const ev = checkEvidence(evidence, FORM_MEDIA_KEY);
  if (typeof ev === "string") return fail(ev);
  if ((await foreignEmsMedia(db, me, ev.files)).length)
    return fail("Часть файлов не найдена: загрузите их заново.");
  const id = await createEmsPunishmentRequest(db, {
    punishmentId,
    kind,
    authorId: me,
    body: text,
    evidence: JSON.stringify(ev),
  });
  if (!id)
    return fail(kind === "workoff" ? "Отработка уже на рассмотрении." : "Обжалование уже на рассмотрении.");
  await notify(db, {
    recipients: (await (kind === "workoff" ? hadHighStaffIds() : appealReviewerIds(p.authorId))).filter(
      (x) => x !== me,
    ),
    category: "discipline",
    group: "rv_discipline",
    title: `${kind === "workoff" ? "Отработка" : "Обжалование"} взыскания №${punishmentId}`,
    body: p.subjectName,
    link: cardLink(punishmentId),
    dedupeKey: `punishment-request:${id}`,
  });
  refresh(punishmentId);
  return {
    ok: true,
    message: kind === "workoff" ? "Отработка отправлена на проверку." : "Обжалование отправлено.",
  };
}

/** Решение по отработке или обжалованию (HighStaff HAD; обжалование — не автор взыскания, кроме куратора HAD). */
export async function decidePunishmentRequest(
  requestId: number,
  approve: boolean,
  comment: string,
): Promise<PunishmentResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  const db = getDb();
  const r = await getEmsPunishmentRequest(db, requestId);
  const p = r ? await getEmsPunishment(db, r.punishmentId) : null;
  if (!me || !r || !p) return fail("Заявка не найдена.");
  const access = await punishmentAccess(viewer, p);
  if (!(r.kind === "workoff" ? access.workoff : access.appeal))
    return fail(
      r.kind === "appeal"
        ? "Обжалование рассматривает HighStaff HAD, не автор взыскания."
        : "Отработку проверяет HighStaff HAD.",
    );
  const c = comment.trim().slice(0, DECISION_COMMENT_MAX);
  if (!approve && !c) return fail("Напишите причину отказа.");
  const done = await decideEmsPunishmentRequest(db, {
    requestId,
    actorId: me,
    approve,
    comment: c || null,
    kindTitle: kindTitle(p.kind),
  });
  if (!done) return fail("Решение уже приняли или взыскание перестало действовать.");
  const what = r.kind === "workoff" ? "Отработка" : "Обжалование";
  await notify(db, {
    recipients: [r.authorId],
    category: "discipline",
    group: "mine_discipline",
    tone: decisionTone(approve),
    title: `${what} взыскания №${p.id}: ${approve ? "принято" : "отклонено"}`,
    body: approve ? (r.kind === "workoff" ? "Взыскание снято." : "Взыскание аннулировано.") : `Причина: ${c}`,
    link: "/ems/me/discipline",
    dedupeKey: `punishment-request:${requestId}:decided`,
  });
  refresh(p.id);
  return { ok: true, message: `${what}: ${approve ? "принято" : "отклонено"}.` };
}

/** Настройки взысканий (Ж4): пределы, меры, сроки, отработка по ступеням — CD/DCD и техадминистратор. */
export async function savePunishmentRules(
  base: unknown,
  raw: unknown,
): Promise<PunishmentResult & { version?: number }> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !(await disciplineRights(viewer)).configure) return fail("Настройки взысканий меняют CD/DCD.");
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return fail("Обновите страницу.");
  const rules = checkPunishmentRules(raw);
  if (typeof rules === "string") return fail(rules);
  const db = getDb();
  const version = await saveEmsNorms(db, {
    scope: PUNISHMENT_RULES_SCOPE,
    base,
    data: JSON.stringify(rules),
    authorId: me,
  });
  if (version === null) return fail("Настройки уже изменил кто-то другой. Обновите страницу.");
  await writeEmsAudit(db, {
    actorId: me,
    action: "norms.save",
    objectType: "norms",
    objectId: "discipline",
    newValue: rules,
    summary: `Настройки взысканий: версия ${version}`,
  });
  revalidatePath("/admin/norms");
  refresh();
  return { ok: true, message: `Сохранено, версия ${version}.`, version };
}
